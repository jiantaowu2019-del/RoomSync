"""Persistent private in-app scheduling; no external notification providers."""

import argparse
import asyncio
import logging
import time
from datetime import timedelta

from fastapi import HTTPException

from . import coordination, ledger
from .config import Settings
from .db import connect

DAY = timedelta(hours=24)


def authorize_share(cur, share_id, actor_id, recipient=False):
    cur.execute("""SELECT s.* FROM payable_shares s JOIN expense_viewers v ON v.expense_id=s.expense_id
                   WHERE s.id=%s AND v.member_id=%s""", (share_id, actor_id))
    share = cur.fetchone()
    if share is None:
        raise HTTPException(404, "Payable share not found.")
    if actor_id != share["recipient_id" if recipient else "debtor_id"]:
        raise HTTPException(403, "Only this share's designated party can perform this action.")
    return share


def notify(cur, member_id, share, kind, body):
    cur.execute("INSERT INTO notifications (member_id,kind,expense_id,body) VALUES (%s,%s,%s,%s)",
                (member_id, kind, share["expense_id"], body))


def change_due(cur, share, actor_id, due_at, reason, extension_id=None):
    cur.execute("""INSERT INTO share_due_events (share_id,actor_id,due_at,reason,extension_id)
                   VALUES (%s,%s,%s,%s,%s) RETURNING id""", (share["id"],actor_id,due_at,reason,extension_id))
    event_id = cur.fetchone()["id"]
    key = f"collection:{share['id']}"
    cur.execute("""INSERT INTO reminder_jobs (job_key,member_id,kind,share_id,next_run_at)
                   VALUES (%s,%s,'COLLECTION',%s,%s) ON CONFLICT (job_key) DO UPDATE
                   SET next_run_at=GREATEST(EXCLUDED.next_run_at, COALESCE(
                       (SELECT max(created_at)+interval '24 hours' FROM notifications WHERE job_key=%s),EXCLUDED.next_run_at))""",
                (key,share["debtor_id"],share["id"],due_at,key))
    ledger.audit(cur, share["expense_id"], actor_id, "DUE_DATE_CHANGED", {"share_id":share["id"],"event_id":event_id,"due_at":due_at.isoformat()})
    return {"id":event_id}


def set_due(cur, share, actor_id, due_at, reason):
    ledger.locked_balance(cur, share["id"])
    share = authorize_share(cur, share["id"], actor_id, recipient=True)
    result = change_due(cur, share, actor_id, due_at, reason)
    notify(cur, share["debtor_id"], share, "DUE_DATE_CHANGED", f"Your share's due date is now {due_at.isoformat()}. {reason}")
    return result


def request_extension(cur, share, actor_id, due_at, reason):
    balance = ledger.locked_balance(cur, share["id"])
    share = authorize_share(cur, share["id"], actor_id)
    if balance["outstanding_minor"] == 0:
        raise HTTPException(409, "A settled share needs no extension.")
    cur.execute("SELECT 1 FROM pending_extensions WHERE share_id=%s", (share["id"],))
    if cur.fetchone():
        raise HTTPException(409, "This share already has a pending extension request.")
    cur.execute("SELECT due_at,clock_timestamp() AS now FROM share_schedules WHERE id=%s", (share["id"],))
    schedule = cur.fetchone()
    if due_at <= max(schedule["due_at"], schedule["now"]):
        raise HTTPException(422, "Request a future date later than the current due date.")
    cur.execute("""INSERT INTO extension_requests (share_id,actor_id,proposed_due_at,reason)
                   VALUES (%s,%s,%s,%s) RETURNING id""", (share["id"],actor_id,due_at,reason))
    request_id = cur.fetchone()["id"]
    ledger.audit(cur, share["expense_id"], actor_id, "EXTENSION_REQUESTED", {"share_id":share["id"],"request_id":request_id})
    notify(cur, share["recipient_id"], share, "EXTENSION_REQUESTED", f"An extension to {due_at.isoformat()} needs your decision. {reason}")
    return {"id":request_id}


def authorize_decision(cur, request_id, actor_id):
    cur.execute("SELECT * FROM extension_requests WHERE id=%s", (request_id,))
    request = cur.fetchone()
    if request is None:
        raise HTTPException(404, "Extension request not found.")
    share = authorize_share(cur, request["share_id"], actor_id, recipient=True)
    return request, share


def decide_extension(cur, request_id, actor_id, accepted, reason):
    request, share = authorize_decision(cur, request_id, actor_id)
    balance = ledger.locked_balance(cur, share["id"])
    request, share = authorize_decision(cur, request_id, actor_id)
    cur.execute("SELECT 1 FROM pending_extensions WHERE request_id=%s", (request_id,))
    if cur.fetchone() is None:
        raise HTTPException(409, "This extension already has a decision.")
    if accepted:
        cur.execute("SELECT due_at,clock_timestamp() AS now FROM share_schedules WHERE id=%s", (share["id"],))
        current = cur.fetchone()
        if balance["outstanding_minor"] == 0 or request["proposed_due_at"] <= max(current["due_at"],current["now"]):
            raise HTTPException(409, "The requested date no longer extends the current obligation; reject or request new terms.")
    cur.execute("INSERT INTO extension_decisions VALUES (%s,%s,%s,%s,clock_timestamp())", (request_id,actor_id,accepted,reason))
    if accepted:
        change_due(cur, share, actor_id, request["proposed_due_at"], reason, request_id)
    ledger.audit(cur, share["expense_id"], actor_id, "EXTENSION_DECIDED", {"request_id":request_id,"accepted":accepted,"reason":reason})
    notify(cur, share["debtor_id"], share, "EXTENSION_DECIDED", f"Your extension was {'approved' if accepted else 'rejected'}. {reason}")
    return {"id":request_id,"accepted":accepted}


def attach_schedules(cur, shares):
    if not shares:
        return
    by_id = {s["id"]:s for s in shares}
    cur.execute("SELECT * FROM share_schedules WHERE id=ANY(%s)", (list(by_id),))
    for row in cur.fetchall():
        by_id[row["id"]]["due_at"] = row["due_at"]
    for share in shares:
        share["extensions"], share["due_history"] = [], []
    cur.execute("""SELECT r.*,m.display_name AS actor,d.accepted,d.reason AS decision_reason,d.created_at AS decided_at,
                          a.display_name AS decided_by FROM extension_requests r JOIN members m ON m.id=r.actor_id
                   LEFT JOIN extension_decisions d ON d.request_id=r.id LEFT JOIN members a ON a.id=d.actor_id
                   WHERE r.share_id=ANY(%s) ORDER BY r.id""", (list(by_id),))
    for row in cur.fetchall():
        by_id[row["share_id"]]["extensions"].append(row)
    cur.execute("""SELECT d.*,m.display_name AS actor FROM share_due_events d JOIN members m ON m.id=d.actor_id
                   WHERE d.share_id=ANY(%s) ORDER BY d.id""", (list(by_id),))
    for row in cur.fetchall():
        by_id[row["share_id"]]["due_history"].append(row)


def ensure_jobs(cur):
    cur.execute("""INSERT INTO reminder_jobs (job_key,member_id,kind,share_id,next_run_at,active)
                   SELECT 'collection:'||s.id,s.debtor_id,'COLLECTION',s.id,d.due_at,
                          s.outstanding_minor>0 AND COALESCE(p.collection_enabled,true) AND
                          (e.group_id IS NULL OR COALESCE(m.status='active',false))
                   FROM share_balances s JOIN share_schedules d ON d.id=s.id JOIN expenses e ON e.id=s.expense_id
                   LEFT JOIN reminder_preferences p ON p.member_id=s.debtor_id
                   LEFT JOIN group_memberships m ON m.group_id=e.group_id AND m.member_id=s.debtor_id
                   ON CONFLICT (job_key) DO UPDATE SET active=EXCLUDED.active,
                       next_run_at=CASE WHEN EXCLUDED.active THEN EXCLUDED.next_run_at ELSE reminder_jobs.next_run_at END
                   WHERE reminder_jobs.active IS DISTINCT FROM EXCLUDED.active""")
    cur.execute("""INSERT INTO reminder_jobs (job_key,member_id,kind,proposal_id)
                   SELECT 'vote:'||p.id||':'||e.member_id,e.member_id,'VOTE',p.id FROM active_proposals a
                   JOIN proposals p ON p.id=a.proposal_id JOIN proposal_electorate e ON e.proposal_id=p.id
                   ON CONFLICT DO NOTHING""")
    cur.execute("""INSERT INTO reminder_jobs (job_key,member_id,kind,proposal_id)
                   SELECT 'consent:'||p.id||':'||s.debtor_id,s.debtor_id,'CONSENT',p.id FROM active_proposals a
                   JOIN proposals p ON p.id=a.proposal_id JOIN proposal_terms t ON t.proposal_id=p.id
                   JOIN payable_shares s ON s.id=t.share_id WHERE t.delta_minor>0 ON CONFLICT DO NOTHING""")
    cur.execute("""INSERT INTO reminder_jobs (job_key,member_id,kind,proposal_id)
                   SELECT 'acceptance:'||p.id,s.debtor_id,'ACCEPTANCE',p.id FROM active_proposals a
                   JOIN proposals p ON p.id=a.proposal_id JOIN disputes d ON d.id=p.dispute_id
                   JOIN payable_shares s ON s.id=d.share_id ON CONFLICT DO NOTHING""")


def action_needed(cur, proposal_id, member_id, kind):
    cur.execute("""SELECT p.*,e.group_id FROM proposals p JOIN active_proposals a ON a.proposal_id=p.id
                   JOIN expenses e ON e.id=p.expense_id JOIN group_memberships m ON m.group_id=e.group_id
                   WHERE p.id=%s AND m.member_id=%s AND m.status='active'""", (proposal_id,member_id))
    proposal = cur.fetchone()
    if proposal is None:
        return None
    if kind == "VOTE":
        cur.execute("""SELECT 1 FROM proposal_events WHERE proposal_id=%s AND kind='VOTE_APPROVED'
                       UNION ALL SELECT 1 FROM proposal_votes WHERE proposal_id=%s AND voter_id=%s""", (proposal_id,proposal_id,member_id))
    elif kind == "CONSENT":
        cur.execute("SELECT 1 FROM proposal_consents WHERE proposal_id=%s AND member_id=%s AND accepted", (proposal_id,member_id))
    else:
        cur.execute("SELECT 1 FROM proposal_acceptances WHERE proposal_id=%s", (proposal_id,))
    return proposal if cur.fetchone() is None else None


def run_due(settings, now=None):
    delivered = 0
    with connect(settings.database_url) as db, db.cursor() as cur:
        cur.execute("SET LOCAL lock_timeout='2s'")
        cur.execute("SELECT clock_timestamp() AS now")
        now = now or cur.fetchone()["now"]
        ensure_jobs(cur)
        cur.execute("SELECT * FROM reminder_jobs WHERE active AND next_run_at<=%s ORDER BY next_run_at,job_key LIMIT 100", (now,))
        candidates = cur.fetchall()
    return sum(deliver_one(settings, candidate, now) for candidate in candidates)


def deliver_one(settings, candidate, now):
    delivered = 0
    with connect(settings.database_url) as db, db.cursor() as cur:
        cur.execute("SET LOCAL lock_timeout='2s'")
        if candidate["share_id"]:
            balance = ledger.locked_balance(cur, candidate["share_id"])
            expense_id = balance["expense_id"]
        else:
            cur.execute("SELECT expense_id FROM proposals WHERE id=%s", (candidate["proposal_id"],))
            expense_id = cur.fetchone()["expense_id"]
            coordination.lock_expense(cur, expense_id)
        cur.execute("SELECT * FROM reminder_jobs WHERE active AND job_key=%s AND next_run_at<=%s FOR UPDATE SKIP LOCKED", (candidate["job_key"],now))
        job = cur.fetchone()
        if job is None:
            return 0
        cur.execute("SELECT group_id FROM expenses WHERE id=%s", (expense_id,))
        group_id = cur.fetchone()["group_id"]
        eligible = False
        if job["kind"] == "COLLECTION":
            cur.execute("""SELECT d.due_at,COALESCE(p.collection_enabled,true) AS enabled,
                   EXISTS(SELECT 1 FROM open_disputes WHERE share_id=%s) OR
                   EXISTS(SELECT 1 FROM pending_extensions WHERE share_id=%s) AS suppressed
                   FROM share_schedules d LEFT JOIN reminder_preferences p ON p.member_id=%s WHERE d.id=%s""",
                        (job["share_id"],job["share_id"],job["member_id"],job["share_id"]))
            schedule = cur.fetchone()
            active = True
            if group_id is not None:
                cur.execute("SELECT 1 FROM group_memberships WHERE group_id=%s AND member_id=%s AND status='active'", (group_id,job["member_id"]))
                active = cur.fetchone() is not None
            eligible = (balance["outstanding_minor"]>0 and not balance["payment_pending"] and not schedule["suppressed"]
                        and schedule["enabled"] and active and schedule["due_at"]<=now)
            body = "A recorded share is due. Review its balance and payment history when convenient."
        else:
            eligible = action_needed(cur,job["proposal_id"],job["member_id"],job["kind"]) is not None
            if not eligible:
                cur.execute("UPDATE reminder_jobs SET active=false WHERE job_key=%s",(job["job_key"],))
                return 0
            body = {"VOTE":"A group proposal awaits your vote.","CONSENT":"Review an exact proposed debt increase; consent is voluntary.","ACCEPTANCE":"A proposed resolution awaits your explicit acceptance."}[job["kind"]]
        cur.execute("SELECT max(created_at) AS last FROM notifications WHERE job_key=%s", (job["job_key"],))
        last = cur.fetchone()["last"]
        if last is not None and now < last+DAY:
            eligible = False
        if eligible:
            slot = max(job["next_run_at"], last+DAY) if last else job["next_run_at"]
            cur.execute("""INSERT INTO notifications (member_id,job_key,scheduled_for,kind,expense_id,group_id,proposal_id,body,created_at)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                        (job["member_id"],job["job_key"],slot,job["kind"],expense_id,group_id,job["proposal_id"],body,now))
            delivered += cur.rowcount
        next_run = max(now + (DAY if eligible else timedelta(minutes=1)), last+DAY if last else now)
        cur.execute("UPDATE reminder_jobs SET next_run_at=%s WHERE job_key=%s", (next_run,job["job_key"]))
    return delivered


def inbox(cur, actor_id):
    cur.execute("""SELECT n.*,r.notification_id IS NOT NULL AS read,m.status AS membership_status,e.group_id AS expense_group_id
                   FROM notifications n LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.member_id=n.member_id
                   LEFT JOIN expenses e ON e.id=n.expense_id
                   LEFT JOIN group_memberships m ON m.group_id=COALESCE(e.group_id,n.group_id) AND m.member_id=n.member_id
                   WHERE n.member_id=%s AND (n.expense_id IS NULL OR EXISTS (
                       SELECT 1 FROM expense_viewers v WHERE v.expense_id=n.expense_id AND v.member_id=n.member_id))
                   ORDER BY n.id DESC LIMIT 200""", (actor_id,))
    notices = cur.fetchall()
    for notice in notices:
        if notice["expense_id"]:
            scope = f"/groups/{notice['expense_group_id']}" if notice["expense_group_id"] and notice["membership_status"] == "active" else "/history"
            notice["href"] = f"{scope}?expense={notice['expense_id']}"
        else:
            notice["href"] = f"/groups/{notice['group_id']}" if notice["membership_status"] == "active" else "/"
    cur.execute("SELECT collection_enabled FROM reminder_preferences WHERE member_id=%s", (actor_id,))
    preference = cur.fetchone()
    return {"notifications":notices,"collection_enabled":preference["collection_enabled"] if preference else True,
            "pending_actions":pending_actions(cur, actor_id)}


def pending_actions(cur, actor_id):
    cur.execute("""SELECT p.id,p.expense_id,e.group_id,'VOTE' AS kind FROM proposals p
                   JOIN active_proposals a ON a.proposal_id=p.id JOIN expenses e ON e.id=p.expense_id
                   JOIN proposal_electorate v ON v.proposal_id=p.id WHERE v.member_id=%s
                   UNION ALL
                   SELECT p.id,p.expense_id,e.group_id,'CONSENT' FROM proposals p
                   JOIN active_proposals a ON a.proposal_id=p.id JOIN expenses e ON e.id=p.expense_id
                   JOIN proposal_terms t ON t.proposal_id=p.id JOIN payable_shares s ON s.id=t.share_id
                   WHERE s.debtor_id=%s AND t.delta_minor>0
                   UNION ALL
                   SELECT p.id,p.expense_id,e.group_id,'ACCEPTANCE' FROM proposals p
                   JOIN active_proposals a ON a.proposal_id=p.id JOIN expenses e ON e.id=p.expense_id
                   JOIN disputes d ON d.id=p.dispute_id JOIN payable_shares s ON s.id=d.share_id
                   WHERE s.debtor_id=%s""", (actor_id,actor_id,actor_id))
    result = []
    for row in cur.fetchall():
        if action_needed(cur,row["id"],actor_id,row["kind"]):
            result.append({**row,"href":f"/groups/{row['group_id']}?expense={row['expense_id']}"})
    return result


def mark_read(cur, notification_id, actor_id):
    cur.execute("""INSERT INTO notification_reads (notification_id,member_id)
                   SELECT n.id,n.member_id FROM notifications n WHERE n.id=%s AND n.member_id=%s
                   ON CONFLICT DO NOTHING""", (notification_id,actor_id))
    cur.execute("SELECT 1 FROM notifications WHERE id=%s AND member_id=%s", (notification_id,actor_id))
    if cur.fetchone() is None:
        raise HTTPException(404, "Notification not found.")
    return {"id":notification_id}


async def worker_loop(settings, stop):
    while not stop.is_set():
        try:
            await asyncio.to_thread(run_due, settings)
        except Exception:
            logging.getLogger(__name__).exception("Reminder delivery failed; durable jobs will retry.")
        try:
            await asyncio.wait_for(stop.wait(), timeout=settings.reminder_interval_seconds)
        except TimeoutError:
            pass


def main():
    parser = argparse.ArgumentParser(description="Deliver due private in-app reminders from persistent jobs.")
    parser.add_argument("--once",action="store_true")
    args = parser.parse_args()
    settings = Settings.from_env()
    while True:
        print(f"Delivered {run_due(settings)} reminder(s).")
        if args.once:
            return
        time.sleep(30)


if __name__ == "__main__":
    main()
