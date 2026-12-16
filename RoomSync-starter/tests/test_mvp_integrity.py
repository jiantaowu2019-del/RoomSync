from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Barrier, Event, local
from uuid import uuid4

import psycopg2
import pytest
from fastapi.testclient import TestClient
from psycopg2.extras import Json

from roomsync import coordination, groups, ledger, proposals
from roomsync.auth import COOKIE
from roomsync.db import connect, migrate
from roomsync.http import Amount, create_app, idempotent
from roomsync.setup import seed_member
from tests.support import PASSWORDS, mock_settings, temporary_schema
from tests.test_slice_one import ORIGIN, detail, write
from tests.test_slice_two import accounts, settings, confirm, ids, report, users
from tests.test_recipient_waivers import alex_share
from tests.test_proposals import fixture, publish, action, voting
from tests.test_reminders_and_exit import leave, due, accept_invite


def prepared(accounts):
    gid,eid,shares,did,terms=fixture(accounts)
    pid=publish(accounts,did,terms).json()["id"]
    voting(accounts,pid)
    for name in ("casey","jordan"):
        assert action(accounts[name],pid,"consents",{"accepted":True}).status_code==201
    return gid,eid,shares,did,pid


@pytest.mark.parametrize("same_key",[True,False])
def test_concurrent_final_votes_execute_one_adjustment(accounts,settings,same_key):
    _,eid,_,did,terms=fixture(accounts)
    pid=publish(accounts,did,terms).json()["id"]
    action(accounts["alex"],pid,"acceptance",{"accepted":True})
    for name in ("casey","jordan"):
        action(accounts[name],pid,"consents",{"accepted":True})
    for name in ("alex","sam"):
        action(accounts[name],pid,"votes",{"choice":"YES"})
    barrier=Barrier(2)
    key=uuid4().hex
    def send(index):
        name="casey" if same_key or index==0 else "jordan"
        with TestClient(create_app(settings),base_url=ORIGIN,cookies={COOKIE:accounts[name].cookies[COOKIE]}) as client:
            barrier.wait(timeout=10)
            return action(client,pid,"votes",{"choice":"YES"},key=key if same_key else None)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(send,range(2)))
    assert sorted(r.status_code for r in results)==([201,201] if same_key else [201,409])
    result=detail(accounts["sam"],eid)
    assert [s["outstanding_minor"] for s in result["shares"]]==[200,2750,2750]
    assert len([e for e in result["proposals"][0]["events"] if e["kind"]=="EXECUTED"])==1


@pytest.mark.parametrize("competing",["receipt","exit"])
@pytest.mark.parametrize("first_kind",["accept","other"])
def test_execution_competes_with_receipt_and_exit_in_both_group_lock_orders(accounts,settings,monkeypatch,competing,first_kind):
    gid,eid,shares,_,pid=prepared(accounts)
    payment_id=report(accounts["alex"],shares["Alex"]["id"],700).json()["id"] if competing=="receipt" else None
    first_locked,other_attempted,release=Event(),Event(),Event()
    context=local()
    original_lock=coordination.lock_group
    original_accept,original_receipt,original_exit=proposals.accept,ledger.decide_payment,groups.exit_group
    def accept(*args):
        context.kind="accept"
        return original_accept(*args)
    def receipt(*args,**kwargs):
        context.kind="other"
        return original_receipt(*args,**kwargs)
    def exit_group(*args):
        context.kind="other"
        return original_exit(*args)
    def gate(cur,group_id):
        kind=getattr(context,"kind",None)
        first=kind==first_kind and not getattr(context,"held",False)
        if kind is not None and kind!=first_kind:
            other_attempted.set()
        original_lock(cur,group_id)
        if first:
            context.held=True
            first_locked.set()
            assert release.wait(10)
    monkeypatch.setattr(proposals,"accept",accept)
    monkeypatch.setattr(ledger,"decide_payment",receipt)
    monkeypatch.setattr(groups,"exit_group",exit_group)
    monkeypatch.setattr(coordination,"lock_group",gate)
    def send(kind):
        name="alex" if kind=="accept" else "sam" if competing=="receipt" else "casey"
        with TestClient(create_app(settings),base_url=ORIGIN,cookies={COOKIE:accounts[name].cookies[COOKIE]}) as client:
            if kind=="accept":
                return action(client,pid,"acceptance",{"accepted":True})
            return confirm(client,payment_id,700) if competing=="receipt" else leave(client,gid)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first=pool.submit(send,first_kind)
        try:
            assert first_locked.wait(10)
            second_kind="other" if first_kind=="accept" else "accept"
            second=pool.submit(send,second_kind)
            assert other_attempted.wait(10)
        finally:
            release.set()
        results={first_kind:first.result(timeout=15),second_kind:second.result(timeout=15)}
    result=detail(accounts["sam"],eid)
    if first_kind=="accept":
        assert results["accept"].status_code==200
        assert results["other"].status_code==(422 if competing=="receipt" else 200)
        assert result["proposals"][0]["status"]=="EXECUTED"
        assert result["shares"][0]["outstanding_minor"]==200
    else:
        assert results["other"].status_code==200
        assert results["accept"].status_code==(200 if competing=="receipt" else 409)
        assert result["proposals"][0]["status"]=="CANCELLED"
        assert result["shares"][0]["outstanding_minor"]==(0 if competing=="receipt" else 700)


def test_late_rejoin_does_not_change_electorate_or_give_vote_authority(accounts):
    gid,eid,shares,did,_=fixture(accounts)
    assert leave(accounts["jordan"],gid).status_code==200
    terms=[{"share_id":shares["Alex"]["id"],"delta_minor":-500},{"share_id":shares["Casey"]["id"],"delta_minor":500}]
    pid=publish(accounts,did,terms).json()["id"]
    assert accounts["alex"].post(f"/api/groups/{gid}/invitations",json={"username":"jordan"},headers={"Origin":ORIGIN}).status_code==204
    assert accept_invite(accounts["jordan"],gid).status_code==204
    p=detail(accounts["jordan"],eid)["proposals"][0]
    assert len(p["electorate"])==3 and p["required_yes_votes"]==2
    assert action(accounts["jordan"],pid,"votes",{"choice":"YES"}).status_code==403


def test_rejoin_requires_current_invitation_and_rejects_stale_acceptance(accounts,settings):
    gid,eid,_,_,_=fixture(accounts)
    casey=accounts["casey"]
    prior=next(g for g in casey.get("/api/groups").json() if g["id"]==gid)["invitation_id"]
    before=detail(casey,eid)["allocations"]
    assert leave(casey,gid).status_code==200
    assert accounts["alex"].post(f"/api/groups/{gid}/invitations",json={"username":"casey"},headers={"Origin":ORIGIN}).status_code==204
    current=next(g for g in casey.get("/api/groups").json() if g["id"]==gid)
    assert current["invitation_id"]!=prior
    assert casey.post(f"/api/groups/{gid}/join",headers={"Origin":ORIGIN}).status_code==409
    assert casey.post(f"/api/groups/{gid}/join",json={"invitation_id":prior},headers={"Origin":ORIGIN}).status_code==409
    assert next(g for g in casey.get("/api/groups").json() if g["id"]==gid)["status"]=="invited"
    assert accept_invite(casey,gid).status_code==204
    assert accept_invite(casey,gid).status_code==204
    assert detail(casey,eid)["allocations"]==before
    with connect(settings.database_url) as db,db.cursor() as cur:
        cur.execute("SELECT count(*) AS total FROM membership_events WHERE group_id=%s AND member_id=%s AND kind='JOINED'",(gid,ids(accounts)["casey"]))
        assert cur.fetchone()["total"]==2


def test_sensitive_new_commands_reject_cross_origin_forged_actor_and_malformed_money(accounts,settings):
    _,eid,shares,did,terms=fixture(accounts)
    before=detail(accounts["alex"],eid)
    for invalid in (True,1.5,0,9007199254740992):
        data=[dict(terms[0],delta_minor=invalid),*terms[1:]]
        assert publish(accounts,did,data).status_code==422
    pid=publish(accounts,did,terms).json()["id"]
    assert action(accounts["casey"],pid,"consents",{"accepted":True,"member_id":ids(accounts)["jordan"]}).status_code==422
    assert accounts["casey"].post(f"/api/proposals/{pid}/consents",json={"accepted":True},headers={"Origin":"https://outside.invalid","Idempotency-Key":uuid4().hex}).status_code==403
    with TestClient(create_app(settings),base_url=ORIGIN) as anonymous:
        assert anonymous.get(f"/api/expenses/{eid}/export").status_code==401
        assert action(anonymous,pid,"votes",{"choice":"YES"}).status_code==401
    for old,new in zip(before["shares"],detail(accounts["sam"],eid)["shares"]):
        assert old["outstanding_minor"]==new["outstanding_minor"]


def test_new_history_and_current_indexes_cannot_be_overwritten(accounts,settings):
    gid,eid,_,did,terms=fixture(accounts)
    pid=publish(accounts,did,terms).json()["id"]
    action(accounts["casey"],pid,"votes",{"choice":"YES","consent_to_increase":True})
    before=detail(accounts["sam"],eid)
    tables=("proposals","proposal_terms","proposal_electorate","proposal_votes","proposal_consents",
            "proposal_acceptances","proposal_events","share_due_events","extension_requests","extension_decisions",
            "membership_events","notifications","notification_reads")
    columns=("reason","delta_minor","member_id","choice","accepted","accepted","kind","reason","reason","reason","kind","body","member_id")
    for table,column in zip(tables,columns):
        for command in (f"UPDATE {table} SET {column}={column}",
                        f"DELETE FROM {table}",f"TRUNCATE {table} CASCADE"):
            with pytest.raises(psycopg2.Error) as error:
                with connect(settings.database_url) as db,db.cursor() as cur:
                    cur.execute(command)
            assert error.value.pgcode=="55000",(table,error.value.pgcode)
    for table in ("active_proposals","pending_extensions"):
        with pytest.raises(psycopg2.Error) as error:
            with connect(settings.database_url) as db,db.cursor() as cur:
                cur.execute(f"DELETE FROM {table}")
        assert error.value.pgcode=="55000"
    assert detail(accounts["sam"],eid)==before


def test_upgrade_real_lifecycle_schema_preserves_closed_threads_waivers_and_original_keys():
    with temporary_schema() as dsn:
        with connect(dsn) as db,db.cursor() as cur:
            cur.execute("CREATE TABLE schema_migrations (name text PRIMARY KEY)")
            for path in sorted((Path(__file__).resolve().parents[1]/"roomsync/migrations").glob("00[1-5]_*.sql")):
                cur.execute(path.read_text(encoding="utf-8"))
                cur.execute("INSERT INTO schema_migrations VALUES (%s)",(path.name,))
            for name,password in PASSWORDS.items():
                seed_member(cur,name,name.capitalize(),password)
            cur.execute("SELECT username,id FROM members")
            members={r["username"]:r["id"] for r in cur.fetchall()}
            eid=ledger.create_expense(cur,members["alex"],"Retained lifecycle history",6000)["id"]
            cur.execute("SELECT * FROM payable_shares WHERE expense_id=%s",(eid,))
            share=cur.fetchone()
            payment=idempotent(cur,members["sam"],"legacy-mvp-key",f"report:{share['id']}",Amount(amount_minor=1000),
                               lambda:ledger.report_payment(cur,share,members["sam"],1000))
            ledger.decide_payment(cur,{**payment,"share_id":share["id"],"expense_id":eid,"amount_minor":1000},members["alex"],amount_minor=1000)
            cur.execute("INSERT INTO financial_adjustments (expense_id,kind,authorized_by,reason) VALUES (%s,'WAIVER',%s,'Retained waiver') RETURNING id",(eid,members["alex"]))
            adjustment_id=cur.fetchone()["id"]
            cur.execute("INSERT INTO share_adjustments VALUES (%s,%s,%s,-500)",(adjustment_id,share["id"],eid))
            cur.execute("INSERT INTO disputes (share_id,opened_by,claimed_minor,outstanding_at_open_minor,reason) VALUES (%s,%s,500,1500,'Original claim') RETURNING id",(share["id"],members["sam"]))
            first=cur.fetchone()["id"]
            cur.execute("INSERT INTO dispute_responses (dispute_id,author_id,body) VALUES (%s,%s,'Original response')",(first,members["alex"]))
            cur.execute("INSERT INTO dispute_lifecycle_events (dispute_id,actor_id,kind,outcome) VALUES (%s,%s,'RESOLVED',%s)",
                        (first,members["sam"],Json({"confirmed_minor":1000,"waived_minor":500,"outstanding_minor":1500})))
            cur.execute("INSERT INTO disputes (share_id,opened_by,claimed_minor,outstanding_at_open_minor,reason,previous_dispute_id) VALUES (%s,%s,100,1500,'Linked claim',%s)",(share["id"],members["sam"],first))
            snapshots={}
            queries={t:f"SELECT * FROM {t} ORDER BY 1" for t in ("expenses","expense_allocations","payable_shares","payments","payment_decisions","disputes","dispute_responses","dispute_lifecycle_events","audit_events","idempotency_records","share_adjustments")}
            queries["financial_adjustments"]="SELECT id,expense_id,kind,authorized_by,reason,created_at FROM financial_adjustments ORDER BY id"
            for table,query in queries.items():
                cur.execute(query); snapshots[table]=cur.fetchall()
        with connect(dsn) as db,db.cursor() as cur:
            migrate(db); migrate(db)
            for table,query in queries.items():
                cur.execute(query); assert cur.fetchall()==snapshots[table]
            for table in ("proposals","membership_events","notifications"):
                cur.execute(f"SELECT count(*) AS total FROM {table}")
                assert cur.fetchone()["total"]==0
        with users(create_app(mock_settings(dsn,ORIGIN))) as clients:
            current=detail(clients["sam"],eid)["shares"][0]
            assert (current["confirmed_minor"],current["waived_minor"],current["redistributed_minor"],current["outstanding_minor"])==(1000,500,0,1500)
            assert [d["status"] for d in current["disputes"]]==["RESOLVED","OPEN"]
            assert current["disputes"][0]["responses"][0]["body"]=="Original response"
            assert clients["casey"].get(f"/api/expenses/{eid}/export").status_code==404
            replay=write(clients["sam"],f"/api/shares/{share['id']}/payments",{"amount_minor":1000},key="legacy-mvp-key")
            assert replay.status_code==201 and replay.json()==payment
            assert detail(clients["sam"],eid)["shares"][0]["outstanding_minor"]==1500
