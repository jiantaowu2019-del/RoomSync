import hashlib
import json

from fastapi import HTTPException
from psycopg2.extras import Json

from . import ledger


def authorize_creation(cur, share_id, actor_id):
    cur.execute("""
        SELECT s.id, s.expense_id, s.debtor_id
        FROM payable_shares s JOIN expense_viewers v ON v.expense_id = s.expense_id
        WHERE s.id = %s AND v.member_id = %s
    """, (share_id, actor_id))
    share = cur.fetchone()
    if share is None:
        raise HTTPException(404, "Payable share not found.")
    if share["debtor_id"] != actor_id:
        raise HTTPException(403, "Only the debtor for this share can open a dispute.")
    return share


def authorize_response(cur, dispute_id, actor_id):
    cur.execute("""
        SELECT d.id, d.share_id, s.expense_id, s.debtor_id, s.recipient_id
        FROM disputes d JOIN payable_shares s ON s.id = d.share_id
        JOIN expense_viewers v ON v.expense_id = s.expense_id
        WHERE d.id = %s AND v.member_id = %s
    """, (dispute_id, actor_id))
    dispute = cur.fetchone()
    if dispute is None:
        raise HTTPException(404, "Dispute not found.")
    if actor_id not in (dispute["debtor_id"], dispute["recipient_id"]):
        raise HTTPException(403, "Only this share's debtor and recipient can respond.")
    return dispute


def create_dispute(cur, share, actor_id, amount_minor, reason):
    # The same Share lock serializes creation with receipt confirmation.
    balance = ledger.locked_balance(cur, share["id"])
    authorize_creation(cur, share["id"], actor_id)
    cur.execute("SELECT group_id FROM expenses WHERE id=%s", (share["expense_id"],))
    group_id = cur.fetchone()["group_id"]
    if group_id is not None:
        from .proposals import require_member
        require_member(cur, group_id, actor_id)
    cur.execute("SELECT 1 FROM open_disputes WHERE share_id = %s", (share["id"],))
    if cur.fetchone():
        raise HTTPException(409, "This share already has an Open dispute.")
    if balance["outstanding_minor"] == 0:
        raise HTTPException(409, "A settled share cannot accept a new dispute.")
    if amount_minor <= 0 or amount_minor > balance["outstanding_minor"]:
        raise HTTPException(422, "The dispute amount must fit the current outstanding balance.")
    cur.execute("SELECT id FROM disputes WHERE share_id = %s ORDER BY id DESC LIMIT 1", (share["id"],))
    previous = cur.fetchone()
    previous_id = previous["id"] if previous else None
    cur.execute("""
        INSERT INTO disputes (share_id, opened_by, claimed_minor, outstanding_at_open_minor, reason, previous_dispute_id)
        VALUES (%s, %s, %s, %s, %s, %s) RETURNING id
    """, (share["id"], actor_id, amount_minor, balance["outstanding_minor"], reason, previous_id))
    dispute_id = cur.fetchone()["id"]
    ledger.audit(cur, share["expense_id"], actor_id, "DISPUTE_OPENED", {
        "dispute_id": dispute_id, "share_id": share["id"], "claimed_minor": amount_minor,
        "outstanding_at_open_minor": balance["outstanding_minor"],
        "previous_dispute_id": previous_id,
    })
    return {"id": dispute_id, "status": "OPEN"}


def add_response(cur, dispute, actor_id, body):
    ledger.locked_balance(cur, dispute["share_id"])
    authorize_response(cur, dispute["id"], actor_id)
    require_open(cur, dispute["id"])
    cur.execute("""
        INSERT INTO dispute_responses (dispute_id, author_id, body)
        VALUES (%s, %s, %s) RETURNING id
    """, (dispute["id"], actor_id, body))
    response_id = cur.fetchone()["id"]
    ledger.audit(cur, dispute["expense_id"], actor_id, "DISPUTE_RESPONSE_ADDED", {
        "dispute_id": dispute["id"], "share_id": dispute["share_id"], "response_id": response_id,
    })
    return {"id": response_id}


def require_open(cur, dispute_id):
    cur.execute("SELECT 1 FROM open_disputes WHERE dispute_id = %s", (dispute_id,))
    if cur.fetchone() is None:
        raise HTTPException(409, "This dispute is read-only and cannot reopen.")


def authorize_closure(cur, dispute_id, actor_id):
    dispute = authorize_response(cur, dispute_id, actor_id)
    if dispute["debtor_id"] != actor_id:
        raise HTTPException(403, "Only this dispute's debtor can resolve or withdraw it.")
    return dispute


def outcome_snapshot(share, thread):
    return {
        "amount_minor": share["amount_minor"], "confirmed_minor": share["confirmed_minor"],
        "waived_minor": share["waived_minor"], "outstanding_minor": share["outstanding_minor"],
        "redistributed_minor": share.get("redistributed_minor", 0),
        "last_response_id": max((r["id"] for r in thread["responses"]), default=None),
        "last_waiver_id": max((w["id"] for w in share["waivers"]), default=None),
        "last_redistribution_id": max((r["id"] for r in share.get("redistributions", [])), default=None),
        "proposal_revision": share.get("proposal_revision", []),
        "payments": [[p["id"], p["status"]] for p in sorted(share["payments"], key=lambda p: p["id"])],
    }


def outcome_revision(snapshot):
    return hashlib.sha256(json.dumps(snapshot, sort_keys=True).encode()).hexdigest()


def close_dispute(cur, dispute, actor_id, kind, expected_revision=None):
    balance = ledger.locked_balance(cur, dispute["share_id"])
    authorize_closure(cur, dispute["id"], actor_id)
    require_open(cur, dispute["id"])
    cur.execute("SELECT id FROM dispute_responses WHERE dispute_id = %s ORDER BY id DESC LIMIT 1", (dispute["id"],))
    responses = cur.fetchall()
    cur.execute("""SELECT a.id FROM share_adjustments l JOIN financial_adjustments a ON a.id=l.adjustment_id
                   WHERE l.share_id=%s AND a.kind='WAIVER' ORDER BY a.id DESC LIMIT 1""", (dispute["share_id"],))
    balance["waivers"] = cur.fetchall()
    cur.execute("""SELECT a.id FROM share_adjustments l JOIN financial_adjustments a ON a.id=l.adjustment_id
                   WHERE l.share_id=%s AND a.kind='REDISTRIBUTION' ORDER BY a.id DESC LIMIT 1""", (dispute["share_id"],))
    balance["redistributions"] = cur.fetchall()
    cur.execute("""SELECT p.id,(SELECT max(id) FROM proposal_votes WHERE proposal_id=p.id) AS vote,
                   (SELECT max(id) FROM proposal_consents WHERE proposal_id=p.id) AS consent,
                   (SELECT max(id) FROM proposal_events WHERE proposal_id=p.id) AS event,
                   (SELECT accepted FROM proposal_acceptances WHERE proposal_id=p.id) AS acceptance
                   FROM proposals p JOIN disputes d ON d.id=p.dispute_id WHERE d.share_id=%s ORDER BY p.id""", (dispute["share_id"],))
    balance["proposal_revision"] = [[p[k] for k in ("id","vote","consent","event","acceptance")] for p in cur.fetchall()]
    cur.execute("""
        SELECT p.id, COALESCE(d.kind, 'REPORTED') AS status FROM payments p
        LEFT JOIN payment_decisions d ON d.payment_id = p.id WHERE p.share_id = %s ORDER BY p.id
    """, (dispute["share_id"],))
    balance["payments"] = cur.fetchall()
    snapshot = outcome_snapshot(balance, {"responses": responses})
    if kind == "RESOLVED" and expected_revision != outcome_revision(snapshot):
        raise HTTPException(409, "The recorded outcome changed. Refresh and review it before resolving.")
    from .proposals import cancel_for_dispute
    cancel_for_dispute(cur, dispute["id"], actor_id)
    cur.execute("""
        INSERT INTO dispute_lifecycle_events (dispute_id, actor_id, kind, outcome)
        VALUES (%s, %s, %s, %s) RETURNING id
    """, (dispute["id"], actor_id, kind, Json(snapshot)))
    event_id = cur.fetchone()["id"]
    ledger.audit(cur, dispute["expense_id"], actor_id, f"DISPUTE_{kind}", {
        "dispute_id": dispute["id"], "share_id": dispute["share_id"], "lifecycle_event_id": event_id,
    })
    return {"id": dispute["id"], "status": kind, "event_id": event_id}


def attach_threads(cur, shares):
    """Attach two independent batch reads to already-authorized, calculated shares."""
    shares_by_id = {share["id"]: share for share in shares}
    for share in shares:
        share["dispute"] = None
        share["disputes"] = []
        share["active_dispute_id"] = None
        share["active_dispute_revision"] = None
    if not shares_by_id:
        return

    # Never join responses into the payment SUM: one receipt could appear many times.
    cur.execute("""
        SELECT d.*, m.display_name AS opened_by_name, COALESCE(e.kind, 'OPEN') AS status,
               e.id AS event_id, e.actor_id AS event_actor_id, a.display_name AS event_actor,
               e.created_at AS event_at, e.outcome AS event_outcome
        FROM disputes d JOIN members m ON m.id = d.opened_by
        LEFT JOIN dispute_lifecycle_events e ON e.dispute_id = d.id
        LEFT JOIN members a ON a.id = e.actor_id
        WHERE d.share_id = ANY(%s) ORDER BY d.id
    """, (list(shares_by_id),))
    threads_by_id = {}
    for thread in cur.fetchall():
        event_id = thread.pop("event_id")
        actor_id, actor, at, outcome = (thread.pop(key) for key in ("event_actor_id", "event_actor", "event_at", "event_outcome"))
        thread["lifecycle_event"] = ({"id": event_id, "actor_id": actor_id, "actor": actor,
                                      "kind": thread["status"], "created_at": at, "outcome": outcome}
                                     if event_id is not None else None)
        thread["responses"] = []
        threads_by_id[thread["id"]] = thread
        shares_by_id[thread["share_id"]]["dispute"] = thread
        shares_by_id[thread["share_id"]]["disputes"].append(thread)
        if thread["status"] == "OPEN":
            shares_by_id[thread["share_id"]]["active_dispute_id"] = thread["id"]
    if not threads_by_id:
        return

    cur.execute("""
        SELECT r.*, m.display_name AS author
        FROM dispute_responses r JOIN members m ON m.id = r.author_id
        WHERE r.dispute_id = ANY(%s) ORDER BY r.id
    """, (list(threads_by_id),))
    for response in cur.fetchall():
        threads_by_id[response["dispute_id"]]["responses"].append(response)
    for share in shares:
        if share["active_dispute_id"] is not None:
            thread = threads_by_id[share["active_dispute_id"]]
            share["active_dispute_revision"] = outcome_revision(outcome_snapshot(share, thread))
