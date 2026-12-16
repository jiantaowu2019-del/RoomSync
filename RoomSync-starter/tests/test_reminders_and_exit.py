from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier
from uuid import uuid4

import pytest
import psycopg2
from fastapi.testclient import TestClient

from roomsync import ledger, reminders
from roomsync.auth import COOKIE
from roomsync.db import connect
from roomsync.http import create_app
from tests.test_slice_one import ORIGIN, detail, write
from tests.test_slice_two import accounts, settings, confirm, ids, publish as expense, report
from tests.test_recipient_waivers import alex_share, walkthrough
from tests.test_dispute_lifecycle import opening, reply, close
from tests.test_proposals import fixture, publish, action, voting


@pytest.fixture(autouse=True)
def notification_precondition(accounts):
    assert write(accounts["alex"],"/api/reminder-preferences",{"collection_enabled":True}).status_code==200


def due(client, share_id, when, *, key=None):
    return write(client,f"/api/shares/{share_id}/due-date",{"due_at":when.isoformat(),"reason":"Local acceptance due date."},key=key)


def leave(client, group_id, *, key=None):
    return write(client,f"/api/groups/{group_id}/exit",{},key=key)


def accept_invite(client,group_id):
    invitation=next(g for g in client.get("/api/groups").json() if g["id"]==group_id)
    return client.post(f"/api/groups/{group_id}/join",json={"invitation_id":invitation["invitation_id"]},headers={"Origin":ORIGIN})


def notices(client):
    result=client.get("/api/notifications")
    assert result.status_code==200
    return result.json()


def test_due_date_extension_authorization_history_and_rescheduling(accounts, settings):
    _,eid,shares=walkthrough(accounts)
    sid=shares["Alex"]["id"]
    before=alex_share(accounts["alex"],eid)
    proposed=datetime.now(timezone.utc)+timedelta(days=10)
    assert due(accounts["alex"],sid,proposed).status_code==403
    assert write(accounts["sam"],f"/api/shares/{sid}/due-date",{"due_at":"2027-01-01T12:00:00","reason":"Missing timezone"}).status_code==422
    old_due=datetime.now(timezone.utc)+timedelta(days=2)
    assert due(accounts["sam"],sid,old_due).status_code==201
    body={"due_at":proposed.isoformat(),"reason":"Please allow additional time."}
    key=uuid4().hex
    request=write(accounts["alex"],f"/api/shares/{sid}/extensions",body,key=key)
    assert request.status_code==201
    assert write(accounts["alex"],f"/api/shares/{sid}/extensions",body,key=key).json()==request.json()
    assert write(accounts["alex"],f"/api/shares/{sid}/extensions",body).status_code==409
    rid=request.json()["id"]
    decision={"accepted":True,"reason":"Approved the requested date."}
    assert write(accounts["alex"],f"/api/extensions/{rid}/decision",decision).status_code==403
    key=uuid4().hex
    saved=write(accounts["sam"],f"/api/extensions/{rid}/decision",decision,key=key)
    assert saved.status_code==200
    assert write(accounts["sam"],f"/api/extensions/{rid}/decision",decision,key=key).json()==saved.json()
    assert write(accounts["sam"],f"/api/extensions/{rid}/decision",decision).status_code==409
    after=alex_share(accounts["alex"],eid)
    assert datetime.fromisoformat(after["due_at"])==proposed
    assert after["extensions"][0]["accepted"] is True and len(after["due_history"])==2
    for field in ("amount_minor","outstanding_minor","confirmed_minor","waived_minor","payments"):
        assert after[field]==before[field]
    with connect(settings.database_url) as db,db.cursor() as cur:
        cur.execute("SELECT next_run_at FROM reminder_jobs WHERE share_id=%s",(sid,))
        assert cur.fetchone()["next_run_at"]==proposed
    assert any(n["kind"]=="EXTENSION_DECIDED" for n in notices(accounts["alex"])["notifications"])


@pytest.mark.parametrize("suppression",["dispute","payment","extension","opt_out","exit","settled"])
def test_collection_reminders_are_suppressed_without_changing_balance(accounts,settings,suppression):
    gid,eid,shares=walkthrough(accounts)
    sid=shares["Alex"]["id"]
    now=datetime.now(timezone.utc)
    assert due(accounts["sam"],sid,now-timedelta(days=1)).status_code==201
    if suppression=="dispute":
        assert opening(accounts["alex"],sid).status_code==201
    elif suppression=="payment":
        assert report(accounts["alex"],sid,100).status_code==201
    elif suppression=="extension":
        assert write(accounts["alex"],f"/api/shares/{sid}/extensions",{"due_at":(now+timedelta(days=10)).isoformat(),"reason":"Pending review."}).status_code==201
    elif suppression=="opt_out":
        assert write(accounts["alex"],"/api/reminder-preferences",{"collection_enabled":False}).status_code==200
    elif suppression=="exit":
        assert leave(accounts["alex"],gid).status_code==200
    else:
        pid=report(accounts["alex"],sid,700).json()["id"]
        assert confirm(accounts["sam"],pid,700).status_code==200
    before=detail(accounts["sam"],eid)
    reminders.run_due(settings,now+timedelta(minutes=1))
    assert not any(n["kind"]=="COLLECTION" and n["expense_id"]==eid for n in notices(accounts["alex"])["notifications"])
    assert detail(accounts["sam"],eid)==before


def test_persistent_notifications_deduplicate_roll_24_hours_and_scope_read_access(accounts,settings):
    _,eid,shares=walkthrough(accounts)
    sid=shares["Alex"]["id"]
    now=datetime.now(timezone.utc)
    due(accounts["sam"],sid,now-timedelta(days=1))
    reminders.run_due(settings,now+timedelta(seconds=1))
    reminders.run_due(settings,now+timedelta(hours=23,minutes=59))
    recorded=[n for n in notices(accounts["alex"])["notifications"] if n["kind"]=="COLLECTION" and n["expense_id"]==eid]
    assert len(recorded)==1 and f"expense={eid}" in recorded[0]["href"]
    nid=recorded[0]["id"]
    assert write(accounts["sam"],f"/api/notifications/{nid}/read",{}).status_code==404
    assert write(accounts["alex"],f"/api/notifications/{nid}/read",{}).status_code==200
    reminders.run_due(settings,now+timedelta(hours=24,seconds=2))
    assert len([n for n in notices(accounts["alex"])["notifications"] if n["kind"]=="COLLECTION" and n["expense_id"]==eid])==2


def test_proposal_action_reminders_are_separate_and_stop_after_completion(accounts,settings):
    _,eid,_,did,terms=fixture(accounts)
    pid=publish(accounts,did,terms).json()["id"]
    now=datetime.now(timezone.utc)+timedelta(seconds=1)
    reminders.run_due(settings,now)
    pending=[a for a in notices(accounts["casey"])["pending_actions"] if a["id"]==pid]
    assert {a["kind"] for a in pending}=={"VOTE","CONSENT"}
    first=[n for n in notices(accounts["casey"])["notifications"] if n["proposal_id"]==pid]
    assert {n["kind"] for n in first}=={"VOTE","CONSENT"}
    action(accounts["casey"],pid,"votes",{"choice":"YES","consent_to_increase":True})
    reminders.run_due(settings,now+timedelta(hours=25))
    assert not [a for a in notices(accounts["casey"])["pending_actions"] if a["id"]==pid]
    assert len([n for n in notices(accounts["casey"])["notifications"] if n["proposal_id"]==pid])==2


def test_exit_preserves_direct_history_settlement_and_export_but_denies_unrelated_records(accounts):
    gid,eid,shares=walkthrough(accounts)
    members=ids(accounts)
    unrelated=expense(accounts["sam"],gid,[members[n] for n in ("sam","casey","jordan")]).json()["id"]
    sid=shares["Alex"]["id"]
    did=opening(accounts["alex"],sid).json()["id"]
    before=detail(accounts["alex"],eid)
    key=uuid4().hex
    saved=leave(accounts["alex"],gid,key=key)
    assert saved.status_code==200 and leave(accounts["alex"],gid,key=key).json()==saved.json()
    assert accounts["alex"].get(f"/api/groups/{gid}").status_code==404
    assert accounts["alex"].get(f"/api/expenses/{unrelated}").status_code==404
    assert accounts["alex"].get(f"/api/expenses/{unrelated}/export").status_code==404
    after=detail(accounts["alex"],eid)
    for old,new in zip(before["shares"],after["shares"]):
        assert {k:v for k,v in new.items() if k!='can_open_dispute'}=={k:v for k,v in old.items() if k!='can_open_dispute'}
    assert not alex_share(accounts["alex"],eid)["can_open_dispute"]
    assert opening(accounts["alex"],shares["Casey"]["id"]).status_code==403
    assert reply(accounts["alex"],did,"I can still discuss my original obligation.").status_code==201
    future=expense(accounts["sam"],gid,[members[n] for n in ("sam","casey","jordan")]).json()["id"]
    assert accounts["alex"].get(f"/api/expenses/{future}").status_code==404
    assert accounts["alex"].post(f"/api/groups/{gid}/join",headers={"Origin":ORIGIN}).status_code==404
    assert {row["id"] for row in accounts["alex"].get("/api/expenses").json()} >= {eid}
    export=accounts["alex"].get("/api/history/export")
    assert export.status_code==200
    exported=export.json()["expenses"]
    assert eid in {e["id"] for e in exported} and not {unrelated,future}&{e["id"] for e in exported}
    assert all("payment_url" not in s for e in exported for s in e["shares"])
    payment_id=report(accounts["alex"],sid,100).json()["id"]
    assert confirm(accounts["sam"],payment_id,100).status_code==200
    assert alex_share(accounts["alex"],eid)["outstanding_minor"]==600
    assert accounts["sam"].post(f"/api/groups/{gid}/invitations",json={"username":"casey"},headers={"Origin":ORIGIN}).status_code==403
    assert accounts["sam"].post(f"/api/groups/{gid}/invitations",json={"username":"alex"},headers={"Origin":ORIGIN}).status_code==204
    assert accept_invite(accounts["alex"],gid).status_code==204
    assert detail(accounts["alex"],eid)["allocations"]==before["allocations"]
    assert accounts["alex"].get(f"/api/expenses/{future}").status_code==200
    assert {s["id"] for s in detail(accounts["alex"],eid)["shares"]}=={s["id"] for s in before["shares"]}


def test_voter_exit_cancels_even_approved_unexecuted_proposals_and_rejoin_does_not_revive(accounts):
    gid,eid,_,did,terms=fixture(accounts)
    pid=publish(accounts,did,terms).json()["id"]
    voting(accounts,pid)
    assert leave(accounts["casey"],gid).status_code==200
    assert detail(accounts["sam"],eid)["proposals"][0]["status"]=="CANCELLED"
    assert action(accounts["casey"],pid,"consents",{"accepted":True}).status_code==403
    assert accounts["alex"].post(f"/api/groups/{gid}/invitations",json={"username":"casey"},headers={"Origin":ORIGIN}).status_code==204
    assert accept_invite(accounts["casey"],gid).status_code==204
    assert action(accounts["casey"],pid,"votes",{"choice":"YES"}).status_code==409


def test_exit_cancellation_notifications_and_membership_roll_back_together(accounts,settings,monkeypatch):
    gid,eid,_,did,terms=fixture(accounts)
    pid=publish(accounts,did,terms).json()["id"]
    original=ledger.audit
    def fail(*args):
        original(*args)
        if args[3]=="PROPOSAL_CANCELLED":
            raise RuntimeError("Injected exit failure")
    with monkeypatch.context() as patch:
        patch.setattr(ledger,"audit",fail)
        with pytest.raises(RuntimeError,match="Injected"):
            leave(accounts["casey"],gid)
    assert accounts["casey"].get(f"/api/groups/{gid}").status_code==200
    assert detail(accounts["sam"],eid)["proposals"][0]["status"]=="ACTIVE"
    with connect(settings.database_url) as db,db.cursor() as cur:
        cur.execute("SELECT 1 FROM membership_events WHERE group_id=%s AND kind='EXITED'",(gid,))
        assert cur.fetchone() is None


def test_concurrent_reminder_workers_deliver_one_notification(accounts,settings):
    _,eid,shares=walkthrough(accounts)
    now=datetime.now(timezone.utc)
    due(accounts["sam"],shares["Alex"]["id"],now-timedelta(days=1))
    barrier=Barrier(2)
    def send(_):
        barrier.wait(timeout=10)
        return reminders.run_due(settings,now+timedelta(seconds=1))
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(send,range(2)))
    assert len([n for n in notices(accounts["alex"])["notifications"] if n["kind"]=="COLLECTION" and n["expense_id"]==eid])==1


def test_rejected_extension_preserves_due_date_reason_and_allows_another_request(accounts):
    _,eid,shares=walkthrough(accounts)
    sid=shares["Alex"]["id"]
    before=alex_share(accounts["alex"],eid)
    body={"due_at":(datetime.now(timezone.utc)+timedelta(days=12)).isoformat(),"reason":"A proposed later date."}
    assert write(accounts["sam"],f"/api/shares/{sid}/extensions",body).status_code==403
    rid=write(accounts["alex"],f"/api/shares/{sid}/extensions",body).json()["id"]
    decision={"accepted":False,"reason":"Please propose another date."}
    key=uuid4().hex
    result=write(accounts["sam"],f"/api/extensions/{rid}/decision",decision,key=key)
    assert result.status_code==200
    assert write(accounts["sam"],f"/api/extensions/{rid}/decision",decision,key=key).json()==result.json()
    after=alex_share(accounts["alex"],eid)
    assert after["due_at"]==before["due_at"] and after["outstanding_minor"]==700
    assert after["extensions"][0]["decision_reason"]==decision["reason"]
    assert after["extensions"][0]["accepted"] is False
    assert write(accounts["alex"],f"/api/shares/{sid}/extensions",body).status_code==201


@pytest.mark.parametrize("operation",["date","approval"])
def test_date_and_extension_job_updates_roll_back_with_audit(accounts,settings,monkeypatch,operation):
    _,eid,shares=walkthrough(accounts)
    sid=shares["Alex"]["id"]
    future=datetime.now(timezone.utc)+timedelta(days=12)
    rid=write(accounts["alex"],f"/api/shares/{sid}/extensions",{"due_at":future.isoformat(),"reason":"Pending extension."}).json()["id"] if operation=="approval" else None
    before=detail(accounts["sam"],eid)
    original=ledger.audit
    def fail(*args):
        original(*args)
        if args[3]=="DUE_DATE_CHANGED":
            raise RuntimeError("Injected schedule failure")
    key=uuid4().hex
    def send():
        return due(accounts["sam"],sid,future,key=key) if operation=="date" else write(accounts["sam"],f"/api/extensions/{rid}/decision",{"accepted":True,"reason":"Approved."},key=key)
    with monkeypatch.context() as patch:
        patch.setattr(ledger,"audit",fail)
        with pytest.raises(RuntimeError,match="Injected"):
            send()
    assert detail(accounts["sam"],eid)==before
    with connect(settings.database_url) as db,db.cursor() as cur:
        cur.execute("SELECT 1 FROM reminder_jobs WHERE share_id=%s",(sid,))
        assert cur.fetchone() is None
    assert send().status_code==(201 if operation=="date" else 200)
    assert send().status_code==(201 if operation=="date" else 200)
    assert len(alex_share(accounts["sam"],eid)["due_history"])==1


def test_failed_notification_insert_keeps_due_job_recoverable(accounts,settings):
    _,eid,shares=walkthrough(accounts)
    sid=shares["Alex"]["id"]
    now=datetime.now(timezone.utc)
    due(accounts["sam"],sid,now-timedelta(days=1))
    with connect(settings.database_url) as db,db.cursor() as cur:
        cur.execute("""CREATE FUNCTION test_failed_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
                       BEGIN RAISE EXCEPTION 'Injected delivery failure'; END; $$""")
        cur.execute("""CREATE TRIGGER test_notification_failure AFTER INSERT ON notifications
                       FOR EACH ROW WHEN (NEW.kind='COLLECTION') EXECUTE FUNCTION test_failed_delivery()""")
    try:
        with pytest.raises(psycopg2.Error,match="Injected delivery failure"):
            reminders.run_due(settings,now+timedelta(seconds=1))
    finally:
        with connect(settings.database_url) as db,db.cursor() as cur:
            cur.execute("DROP TRIGGER test_notification_failure ON notifications")
            cur.execute("DROP FUNCTION test_failed_delivery()")
    assert not [n for n in notices(accounts["alex"])["notifications"] if n["kind"]=="COLLECTION" and n["expense_id"]==eid]
    reminders.run_due(settings,now+timedelta(seconds=2))
    assert len([n for n in notices(accounts["alex"])["notifications"] if n["kind"]=="COLLECTION" and n["expense_id"]==eid])==1


def test_rejoin_reactivates_a_due_job_without_reusing_an_old_delivery_slot(accounts,settings):
    gid,eid,shares=walkthrough(accounts)
    now=datetime.now(timezone.utc)
    sid=shares["Alex"]["id"]
    due(accounts["sam"],sid,now-timedelta(days=1))
    reminders.run_due(settings,now+timedelta(seconds=1))
    assert leave(accounts["alex"],gid).status_code==200
    reminders.run_due(settings,now+timedelta(seconds=2))
    with connect(settings.database_url) as db,db.cursor() as cur:
        cur.execute("SELECT active FROM reminder_jobs WHERE share_id=%s",(sid,))
        assert cur.fetchone()["active"] is False
    assert accounts["sam"].post(f"/api/groups/{gid}/invitations",json={"username":"alex"},headers={"Origin":ORIGIN}).status_code==204
    assert accept_invite(accounts["alex"],gid).status_code==204
    reminders.run_due(settings,now+timedelta(hours=25))
    deliveries=[n for n in notices(accounts["alex"])["notifications"] if n["kind"]=="COLLECTION" and n["expense_id"]==eid]
    assert len(deliveries)==2 and deliveries[0]["scheduled_for"]!=deliveries[1]["scheduled_for"]
