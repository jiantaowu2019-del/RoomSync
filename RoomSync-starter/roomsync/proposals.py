"""Immutable proposal terms, public votes, personal consent and atomic execution."""

from fastapi import HTTPException
from psycopg2.extras import Json

from . import coordination, ledger

LIMIT = 9007199254740991
TERMINAL = ("VOTE_REJECTED", "WITHDRAWN", "CANCELLED", "SUPERSEDED", "CONSENT_REFUSED", "EXECUTED")


def authorize(cur, proposal_id, actor_id):
    cur.execute("""
        SELECT p.*, e.group_id, d.share_id AS disputed_share_id, s.debtor_id
        FROM proposals p JOIN disputes d ON d.id=p.dispute_id
        JOIN payable_shares s ON s.id=d.share_id JOIN expenses e ON e.id=p.expense_id
        JOIN expense_viewers v ON v.expense_id=e.id
        WHERE p.id=%s AND v.member_id=%s
    """, (proposal_id, actor_id))
    proposal = cur.fetchone()
    if proposal is None:
        raise HTTPException(404, "Proposal not found.")
    return proposal


def require_member(cur, group_id, actor_id):
    cur.execute("SELECT 1 FROM group_memberships WHERE group_id=%s AND member_id=%s AND status='active'", (group_id, actor_id))
    if cur.fetchone() is None:
        raise HTTPException(403, "Active group membership is required for proposal actions.")


def require_active(cur, proposal_id):
    cur.execute("SELECT 1 FROM active_proposals WHERE proposal_id=%s", (proposal_id,))
    if cur.fetchone() is None:
        raise HTTPException(409, "This proposal has ended and is read-only.")


def authorize_action(cur, proposal_id, actor_id, action):
    proposal = authorize(cur, proposal_id, actor_id)
    require_member(cur, proposal["group_id"], actor_id)
    if action == "vote":
        cur.execute("SELECT 1 FROM proposal_electorate WHERE proposal_id=%s AND member_id=%s", (proposal_id, actor_id))
        allowed = cur.fetchone() is not None
    elif action == "consent":
        cur.execute("""SELECT 1 FROM proposal_terms t JOIN payable_shares s ON s.id=t.share_id
                       WHERE t.proposal_id=%s AND s.debtor_id=%s AND t.delta_minor>0""", (proposal_id, actor_id))
        allowed = cur.fetchone() is not None
    else:
        allowed = actor_id == proposal["debtor_id" if action == "accept" else "author_id"]
    if not allowed:
        raise HTTPException(403, "You are not authorized for this proposal action.")
    return proposal


def locked(cur, proposal_id, actor_id):
    proposal = authorize(cur, proposal_id, actor_id)
    coordination.lock_group(cur, proposal["group_id"])
    proposal = authorize(cur, proposal_id, actor_id)
    require_member(cur, proposal["group_id"], actor_id)
    require_active(cur, proposal_id)
    return proposal


def event(cur, proposal, actor_id, kind, details=None):
    cur.execute("INSERT INTO proposal_events (proposal_id,actor_id,kind,details) VALUES (%s,%s,%s,%s) RETURNING id",
                (proposal["id"], actor_id, kind, Json(details or {})))
    event_id = cur.fetchone()["id"]
    ledger.audit(cur, proposal["expense_id"], actor_id, "PROPOSAL_" + kind,
                 {"proposal_id": proposal["id"], "event_id": event_id, **(details or {})})


def publish(cur, dispute, actor_id, terms, reason):
    coordination.lock_expense(cur, dispute["expense_id"])
    cur.execute("SELECT group_id FROM expenses WHERE id=%s", (dispute["expense_id"],))
    group_id = cur.fetchone()["group_id"]
    if group_id is None:
        raise HTTPException(409, "Group proposals are unavailable for private two-person expenses.")
    require_member(cur, group_id, actor_id)
    from .disputes import authorize_response, require_open
    dispute = authorize_response(cur, dispute["id"], actor_id)
    require_open(cur, dispute["id"])
    cur.execute("SELECT 1 FROM active_proposals WHERE dispute_id=%s", (dispute["id"],))
    if cur.fetchone():
        raise HTTPException(409, "This dispute already has an active proposal.")
    changes = {term["share_id"]: term["delta_minor"] for term in terms}
    if len(changes) != len(terms) or len(changes) < 2 or sum(changes.values()) != 0 or dispute["share_id"] not in changes:
        raise HTTPException(422, "Choose distinct existing shares, including this share, with changes summing to zero.")
    balances = {}
    for share_id in sorted(changes):
        cur.execute("SELECT expense_id,recipient_id FROM payable_shares WHERE id=%s", (share_id,))
        identity = cur.fetchone()
        if identity is None or identity["expense_id"] != dispute["expense_id"] or identity["recipient_id"] != dispute["recipient_id"]:
            raise HTTPException(422, "Every share must belong to this expense and recipient.")
        balance = ledger.locked_balance(cur, share_id)
        require_member(cur, group_id, balance["debtor_id"])
        remaining = balance["outstanding_minor"] + changes[share_id]
        if not 0 <= remaining <= LIMIT:
            raise HTTPException(422, "Proposed changes must fit the latest balances.")
        balances[share_id] = balance["outstanding_minor"]
    cur.execute("SELECT member_id FROM group_memberships WHERE group_id=%s AND status='active' ORDER BY member_id", (group_id,))
    electorate = [row["member_id"] for row in cur.fetchall()]
    cur.execute("""INSERT INTO proposals (dispute_id,expense_id,recipient_id,author_id,reason,required_yes_votes)
                   VALUES (%s,%s,%s,%s,%s,%s) RETURNING id""",
                (dispute["id"], dispute["expense_id"], dispute["recipient_id"], actor_id, reason, len(electorate)//2 + 1))
    proposal_id = cur.fetchone()["id"]
    cur.executemany("INSERT INTO proposal_electorate VALUES (%s,%s)", [(proposal_id, m) for m in electorate])
    cur.executemany("INSERT INTO proposal_terms VALUES (%s,%s,%s,%s,%s)",
                    [(proposal_id, dispute["expense_id"], sid, delta, balances[sid]) for sid, delta in changes.items()])
    ledger.audit(cur, dispute["expense_id"], actor_id, "PROPOSAL_PUBLISHED", {"proposal_id": proposal_id})
    return {"id": proposal_id, "status": "ACTIVE"}


def vote(cur, proposal_id, actor_id, choice, consent_to_increase):
    proposal = locked(cur, proposal_id, actor_id)
    cur.execute("SELECT 1 FROM proposal_electorate WHERE proposal_id=%s AND member_id=%s", (proposal_id, actor_id))
    if cur.fetchone() is None:
        raise HTTPException(403, "You were not in this proposal's fixed electorate.")
    cur.execute("SELECT 1 FROM proposal_events WHERE proposal_id=%s AND kind='VOTE_APPROVED'", (proposal_id,))
    if cur.fetchone():
        raise HTTPException(409, "The group vote is final; individual consent and author acceptance remain separate.")
    if consent_to_increase and choice != "YES":
        raise HTTPException(422, "Only an explicitly disclosed affirmative vote can also give consent.")
    cur.execute("INSERT INTO proposal_votes (proposal_id,voter_id,choice) VALUES (%s,%s,%s) RETURNING id", (proposal_id, actor_id, choice))
    vote_id = cur.fetchone()["id"]
    ledger.audit(cur, proposal["expense_id"], actor_id, "PROPOSAL_VOTE_RECORDED", {"proposal_id": proposal_id, "vote_id": vote_id, "choice": choice})
    if consent_to_increase:
        consent(cur, proposal_id, actor_id, True, evaluate_after=False)
    evaluate(cur, proposal, actor_id)
    return {"id": vote_id}


def consent(cur, proposal_id, actor_id, accepted, *, evaluate_after=True):
    proposal = locked(cur, proposal_id, actor_id)
    cur.execute("""SELECT 1 FROM proposal_terms t JOIN payable_shares s ON s.id=t.share_id
                   WHERE t.proposal_id=%s AND s.debtor_id=%s AND t.delta_minor>0""", (proposal_id, actor_id))
    if cur.fetchone() is None:
        raise HTTPException(403, "Only a member receiving a disclosed debt increase can consent or refuse.")
    cur.execute("INSERT INTO proposal_consents (proposal_id,member_id,accepted) VALUES (%s,%s,%s) RETURNING id", (proposal_id, actor_id, accepted))
    consent_id = cur.fetchone()["id"]
    ledger.audit(cur, proposal["expense_id"], actor_id, "PROPOSAL_CONSENT_RECORDED", {"proposal_id": proposal_id, "accepted": accepted})
    if not accepted:
        event(cur, proposal, actor_id, "CONSENT_REFUSED")
    elif evaluate_after:
        evaluate(cur, proposal, actor_id)
    return {"id": consent_id}


def accept(cur, proposal_id, actor_id, accepted):
    proposal = locked(cur, proposal_id, actor_id)
    if actor_id != proposal["debtor_id"]:
        raise HTTPException(403, "Only the dispute author can accept this resolution.")
    cur.execute("SELECT 1 FROM proposal_acceptances WHERE proposal_id=%s", (proposal_id,))
    if cur.fetchone():
        raise HTTPException(409, "The author decision is already recorded.")
    cur.execute("INSERT INTO proposal_acceptances VALUES (%s,%s,%s,clock_timestamp())", (proposal_id, actor_id, accepted))
    ledger.audit(cur, proposal["expense_id"], actor_id, "PROPOSAL_AUTHOR_DECISION", {"proposal_id": proposal_id, "accepted": accepted})
    if not accepted:
        event(cur, proposal, actor_id, "CANCELLED", {"reason": "Dispute author declined the terms."})
    else:
        evaluate(cur, proposal, actor_id)
    return {"id": proposal_id, "accepted": accepted}


def withdraw(cur, proposal_id, actor_id):
    proposal = locked(cur, proposal_id, actor_id)
    if actor_id != proposal["author_id"]:
        raise HTTPException(403, "Only the proposal author can withdraw it.")
    event(cur, proposal, actor_id, "WITHDRAWN")
    return {"id": proposal_id, "status": "WITHDRAWN"}


def evaluate(cur, proposal, actor_id):
    proposal_id = proposal["id"]
    cur.execute("SELECT 1 FROM proposal_events WHERE proposal_id=%s AND kind='VOTE_APPROVED'", (proposal_id,))
    approved = cur.fetchone() is not None
    if not approved:
        cur.execute("SELECT count(*) AS total FROM proposal_electorate WHERE proposal_id=%s", (proposal_id,))
        total = cur.fetchone()["total"]
        cur.execute("""SELECT choice FROM (SELECT DISTINCT ON (voter_id) voter_id,choice FROM proposal_votes
                       WHERE proposal_id=%s ORDER BY voter_id,id DESC) latest""", (proposal_id,))
        votes = cur.fetchall()
        yes = sum(v["choice"] == "YES" for v in votes)
        if yes >= proposal["required_yes_votes"]:
            event(cur, proposal, actor_id, "VOTE_APPROVED")
        elif yes + total - len(votes) < proposal["required_yes_votes"]:
            event(cur, proposal, actor_id, "VOTE_REJECTED")
            return
        else:
            return
    cur.execute("""SELECT t.*,s.debtor_id FROM proposal_terms t JOIN payable_shares s ON s.id=t.share_id
                   WHERE t.proposal_id=%s ORDER BY t.share_id""", (proposal_id,))
    terms = cur.fetchall()
    cur.execute("""SELECT member_id,accepted FROM (SELECT DISTINCT ON (member_id) member_id,accepted
                   FROM proposal_consents WHERE proposal_id=%s ORDER BY member_id,id DESC) latest""", (proposal_id,))
    consents = {c["member_id"]: c["accepted"] for c in cur.fetchall()}
    if any(not consents.get(t["debtor_id"], False) for t in terms if t["delta_minor"] > 0):
        return
    cur.execute("SELECT accepted FROM proposal_acceptances WHERE proposal_id=%s", (proposal_id,))
    acceptance = cur.fetchone()
    if acceptance is None or not acceptance["accepted"]:
        return
    for term in terms:
        balance = ledger.locked_balance(cur, term["share_id"])
        if not 0 <= balance["outstanding_minor"] + term["delta_minor"] <= LIMIT:
            event(cur, proposal, actor_id, "CANCELLED", {"reason": "Latest balances no longer permit these exact terms."})
            return
    cur.execute("""INSERT INTO financial_adjustments (expense_id,kind,authorized_by,reason,proposal_id)
                   VALUES (%s,'REDISTRIBUTION',%s,%s,%s) RETURNING id""",
                (proposal["expense_id"], actor_id, proposal["reason"], proposal_id))
    adjustment_id = cur.fetchone()["id"]
    cur.executemany("INSERT INTO share_adjustments VALUES (%s,%s,%s,%s)",
                    [(adjustment_id,t["share_id"],proposal["expense_id"],t["delta_minor"]) for t in terms])
    event(cur, proposal, actor_id, "EXECUTED", {"adjustment_id": adjustment_id})


def cancel_for_dispute(cur, dispute_id, actor_id):
    cur.execute("SELECT p.* FROM proposals p JOIN active_proposals a ON a.proposal_id=p.id WHERE p.dispute_id=%s", (dispute_id,))
    for proposal in cur.fetchall():
        event(cur, proposal, actor_id, "CANCELLED", {"reason": "Dispute was explicitly closed."})


def supersede_for_share(cur, share_id, actor_id):
    cur.execute("""SELECT p.* FROM proposals p JOIN active_proposals a ON a.proposal_id=p.id
                   JOIN proposal_terms t ON t.proposal_id=p.id WHERE t.share_id=%s""", (share_id,))
    for proposal in cur.fetchall():
        event(cur, proposal, actor_id, "SUPERSEDED", {"reason": "Recipient waived an affected share."})


def cancel_for_exit(cur, group_id, actor_id):
    cur.execute("""SELECT p.* FROM proposals p JOIN active_proposals a ON a.proposal_id=p.id
                   JOIN expenses e ON e.id=p.expense_id JOIN proposal_electorate v ON v.proposal_id=p.id
                   WHERE e.group_id=%s AND v.member_id=%s""", (group_id, actor_id))
    for proposal in cur.fetchall():
        event(cur, proposal, actor_id, "CANCELLED", {"reason": "An eligible voter left the group."})


def attach_history(cur, expense):
    cur.execute("""SELECT p.*,d.share_id AS disputed_share_id,m.display_name AS author FROM proposals p JOIN members m ON m.id=p.author_id
                   JOIN disputes d ON d.id=p.dispute_id
                   WHERE expense_id=%s ORDER BY p.id""", (expense["id"],))
    items = cur.fetchall()
    expense["proposals"] = items
    for share in expense["shares"]:
        share["proposal_revision"] = []
    if not items:
        return
    by_id = {p["id"]: p for p in items}
    for table, field, author_column in (
        ("proposal_terms", "terms", None), ("proposal_electorate", "electorate", "member_id"),
        ("proposal_votes", "votes", "voter_id"), ("proposal_consents", "consents", "member_id"),
        ("proposal_acceptances", "acceptances", "actor_id"), ("proposal_events", "events", "actor_id"),
    ):
        for p in items:
            p[field] = []
        if author_column:
            cur.execute(f"SELECT t.*,m.display_name AS actor FROM {table} t JOIN members m ON m.id=t.{author_column} WHERE proposal_id=ANY(%s) ORDER BY t.proposal_id,t.created_at" if table != "proposal_electorate" else
                        "SELECT t.*,m.display_name AS actor FROM proposal_electorate t JOIN members m ON m.id=t.member_id WHERE proposal_id=ANY(%s) ORDER BY member_id", (list(by_id),))
        else:
            cur.execute("""SELECT t.*,s.debtor_id,m.display_name AS debtor FROM proposal_terms t
                           JOIN payable_shares s ON s.id=t.share_id JOIN members m ON m.id=s.debtor_id
                           WHERE proposal_id=ANY(%s) ORDER BY share_id""", (list(by_id),))
        for row in cur.fetchall():
            by_id[row["proposal_id"]][field].append(row)
    for p in items:
        terminal = [e for e in p["events"] if e["kind"] in TERMINAL]
        p["status"] = terminal[-1]["kind"] if terminal else "ACTIVE"
        p["vote_status"] = "APPROVED" if any(e["kind"] == "VOTE_APPROVED" for e in p["events"]) else "REJECTED" if p["status"] == "VOTE_REJECTED" else "PENDING"
        for share in expense["shares"]:
            if share["id"] == p["disputed_share_id"]:
                share["proposal_revision"].append([p["id"], max((v["id"] for v in p["votes"]),default=None),
                    max((c["id"] for c in p["consents"]),default=None), max((e["id"] for e in p["events"]),default=None),
                    p["acceptances"][0]["accepted"] if p["acceptances"] else None])
