"""The product projection is scoped, actionable, bounded and financially read-only."""
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

from fastapi.testclient import TestClient

from roomsync import reminders
from roomsync.db import connect
from roomsync.http import create_app
from tests.test_slice_one import ORIGIN, detail, write
from tests.test_slice_two import accounts, settings, group, ids, publish as expense, report, confirm
from tests.test_proposals import fixture, publish, action
from tests.test_recipient_waivers import walkthrough
from tests.test_dispute_lifecycle import opening, close


def home(client):
    result=client.get("/api/home")
    assert result.status_code==200, result.text
    return result.json()


def target(task, **expected):
    parsed=urlparse(task["href"])
    values=parse_qs(parsed.query)
    for key,value in expected.items():
        assert values[key]==[str(value)]
    return parsed.path


def test_home_has_only_authorized_personal_tasks_and_no_money_side_effects(accounts,settings):
    gid=group(accounts,"Projection access",("sam",),pending=("casey",))
    eid=expense(accounts["alex"],gid,[ids(accounts)[n] for n in ("alex","sam")],total=6000).json()["id"]
    before=detail(accounts["alex"],eid)
    sid=before["shares"][0]["id"]
    tasks=[t for t in home(accounts["sam"])["tasks"] if t["expense_id"]==eid]
    assert len(tasks)==1 and tasks[0]["kind"]=="PAYMENT" and tasks[0]["amount_minor"]==3000
    assert target(tasks[0],expense=eid,share=sid,action="payment")==f"/groups/{gid}"
    assert not any(t["expense_id"]==eid for t in home(accounts["alex"])["tasks"])
    for name in ("casey","jordan"):
        data=home(accounts[name])
        assert not any(t["expense_id"]==eid for t in data["tasks"])
        assert accounts[name].get(f"/api/expenses/{eid}").status_code==404
    assert "password" not in str(home(accounts["sam"])) and "payment_url" not in str(home(accounts["sam"]))
    assert detail(accounts["alex"],eid)==before
    with TestClient(create_app(settings),base_url=ORIGIN) as outsider:
        assert outsider.get("/api/home").status_code==401


def test_receipt_and_extension_targets_use_real_ids_and_disappear_after_decision(accounts):
    gid,eid,shares=walkthrough(accounts)
    sid=shares["Alex"]["id"]
    payment=report(accounts["alex"],sid,100).json()["id"]
    future=(datetime.now(timezone.utc)+timedelta(days=20)).isoformat()
    request=write(accounts["alex"],f"/api/shares/{sid}/extensions",{"due_at":future,"reason":"More time."}).json()["id"]
    tasks=[t for t in home(accounts["sam"])["tasks"] if t["expense_id"]==eid]
    receipt=next(t for t in tasks if t["kind"]=="RECEIPT")
    assert receipt["amount_minor"]==100
    target(receipt,expense=eid,share=sid,payment=payment,action="receipt")
    extension=next(t for t in tasks if t["kind"]=="EXTENSION")
    target(extension,expense=eid,share=sid,extension=request,action="extension")
    assert confirm(accounts["sam"],payment,100).status_code==200
    assert write(accounts["sam"],f"/api/extensions/{request}/decision",{"accepted":False,"reason":"Existing date applies."}).status_code==200
    after=[t for t in home(accounts["sam"])["tasks"] if t["share_id"]==sid]
    assert not any(t["kind"] in ("RECEIPT","EXTENSION") for t in after)


def test_proposal_decisions_are_separate_exact_targets_and_terminal_tasks_stop(accounts):
    gid,eid,shares,did,terms=fixture(accounts)
    pid=publish(accounts,did,terms).json()["id"]
    tasks=[t for t in home(accounts["casey"])["tasks"] if t.get("proposal_id")==pid]
    assert {t["kind"] for t in tasks}=={"VOTE","CONSENT"}
    for task in tasks:
        target(task,expense=eid,share=shares["Alex"]["id"],view="resolution",proposal=pid,action=task["kind"].lower())
    assert next(t for t in tasks if t["kind"]=="CONSENT")["amount_minor"]==250
    assert any(t["kind"]=="ACCEPTANCE" and t.get("proposal_id")==pid for t in home(accounts["alex"])["tasks"])
    before=detail(accounts["alex"],eid)
    home(accounts["sam"])
    assert detail(accounts["alex"],eid)==before
    assert action(accounts["casey"],pid,"consents",{"accepted":False}).status_code==201
    assert not any(t.get("proposal_id")==pid for t in home(accounts["casey"])["tasks"])


def test_collection_targets_and_exit_history_remain_scoped(accounts,settings):
    gid,eid,shares=walkthrough(accounts)
    sid=shares["Alex"]["id"]
    assert write(accounts["alex"],"/api/reminder-preferences",{"collection_enabled":True}).status_code==200
    due=datetime.now(timezone.utc)-timedelta(days=1)
    assert write(accounts["sam"],f"/api/shares/{sid}/due-date",{"due_at":due.isoformat(),"reason":"Synthetic overdue date."}).status_code==201
    reminders.run_due(settings,datetime.now(timezone.utc)+timedelta(minutes=1))
    inbox=accounts["alex"].get("/api/notifications").json()
    notice=next(n for n in inbox["notifications"] if n["expense_id"]==eid and n["kind"]=="COLLECTION")
    assert target(notice,expense=eid,share=sid,action="payment")==f"/groups/{gid}"
    assert write(accounts["alex"],f"/api/notifications/{notice['id']}/read",{}).status_code==200
    assert any(t["share_id"]==sid for t in home(accounts["alex"])["tasks"])
    unrelated=expense(accounts["sam"],gid,[ids(accounts)[n] for n in ("sam","casey")],total=8000).json()["id"]
    assert write(accounts["alex"],f"/api/groups/{gid}/exit",{}).status_code==200
    retained=[t for t in home(accounts["alex"])["tasks"] if t["expense_id"]==eid]
    assert retained and all(urlparse(t["href"]).path=="/history" for t in retained)
    assert not any(t["expense_id"]==unrelated for t in home(accounts["alex"])["tasks"])
    assert accounts["alex"].get(f"/api/expenses/{unrelated}").status_code==404
    notices=accounts["alex"].get("/api/notifications").json()["notifications"]
    old=next(n for n in notices if n["id"]==notice["id"])
    assert target(old,expense=eid,share=sid,action="payment")=="/history" and old["read"]
