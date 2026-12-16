from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from roomsync import ledger
from roomsync.auth import COOKIE
from roomsync.db import connect
from roomsync.http import create_app
from tests.test_slice_one import ORIGIN, detail, write
from tests.test_slice_two import accounts, settings, confirm, ids, report
from tests.test_recipient_waivers import alex_share, waive, walkthrough
from tests.test_dispute_lifecycle import close, opening


def fixture(accounts):
    group_id, expense_id, shares = walkthrough(accounts)
    dispute_id = opening(accounts["alex"], shares["Alex"]["id"]).json()["id"]
    terms = [{"share_id": shares[name]["id"], "delta_minor": amount}
             for name, amount in (("Alex", -500), ("Casey", 250), ("Jordan", 250))]
    return group_id, expense_id, shares, dispute_id, terms


def publish(accounts, dispute_id, terms, *, key=None):
    return write(accounts["sam"], f"/api/disputes/{dispute_id}/proposals", {"reason": "Redistribute the disputed five dollars.", "terms": terms}, key=key)


def action(client, proposal_id, kind, body=None, *, key=None):
    return write(client, f"/api/proposals/{proposal_id}/{kind}", {} if body is None else body, key=key)


def voting(accounts, proposal_id):
    for name in ("alex", "sam", "casey"):
        assert action(accounts[name], proposal_id, "votes", {"choice": "YES"}).status_code == 201


def test_vote_alone_never_increases_debt_and_execution_preserves_financial_categories(accounts):
    _, expense_id, shares, dispute_id, terms = fixture(accounts)
    proposal_id = publish(accounts, dispute_id, terms).json()["id"]
    before = detail(accounts["alex"], expense_id)
    voting(accounts, proposal_id)
    approved = detail(accounts["alex"], expense_id)
    assert approved["proposals"][0]["vote_status"] == "APPROVED"
    assert approved["proposals"][0]["status"] == "ACTIVE"
    for old,new in zip(before["shares"],approved["shares"]):
        for field in ("amount_minor","confirmed_minor","waived_minor","redistributed_minor","outstanding_minor","payments","waivers","dispute"):
            assert new[field] == old[field]
    assert action(accounts["jordan"], proposal_id, "votes", {"choice": "YES"}).status_code == 409
    assert action(accounts["alex"], proposal_id, "acceptance", {"accepted": True}).status_code == 200
    for name in ("casey", "jordan"):
        assert action(accounts[name], proposal_id, "consents", {"accepted": True}).status_code == 201
    result = detail(accounts["alex"], expense_id)
    balances = {s["debtor"]: s for s in result["shares"]}
    assert [balances[n]["outstanding_minor"] for n in ("Alex", "Casey", "Jordan")] == [200, 2750, 2750]
    assert (balances["Alex"]["confirmed_minor"], balances["Alex"]["waived_minor"], balances["Alex"]["redistributed_minor"]) == (1800, 0, -500)
    assert result["allocations"] == before["allocations"] and result["outstanding_minor"] == before["outstanding_minor"] == 5700
    assert balances["Alex"]["dispute"]["status"] == "OPEN"
    assert result["proposals"][0]["status"] == "EXECUTED"
    assert balances["Alex"]["waivers"] == []
    assert len(result["proposals"][0]["votes"]) == 3
    assert close(accounts["alex"],dispute_id,"resolve",balances["Alex"]["active_dispute_revision"]).status_code == 200


def test_vote_changes_early_failure_and_history_lock(accounts):
    _, expense_id, _, dispute_id, terms = fixture(accounts)
    pid = publish(accounts, dispute_id, terms).json()["id"]
    for name, choice in (("alex", "NO"), ("alex", "YES"), ("sam", "NO"), ("casey", "NO")):
        assert action(accounts[name], pid, "votes", {"choice": choice}).status_code == 201
    proposal = detail(accounts["sam"], expense_id)["proposals"][0]
    assert proposal["status"] == "VOTE_REJECTED" and len(proposal["votes"]) == 4
    assert action(accounts["sam"], pid, "votes", {"choice": "YES"}).status_code == 409
    assert publish(accounts, dispute_id, terms).status_code == 201


def test_explicit_yes_consent_and_author_acceptance_remain_distinct(accounts):
    _, expense_id, _, dispute_id, terms = fixture(accounts)
    pid = publish(accounts, dispute_id, terms).json()["id"]
    for name in ("sam", "casey", "jordan"):
        assert action(accounts[name], pid, "votes", {"choice": "YES", "consent_to_increase": name != "sam"}).status_code == 201
    assert detail(accounts["alex"], expense_id)["proposals"][0]["status"] == "ACTIVE"
    assert action(accounts["sam"], pid, "acceptance", {"accepted": True}).status_code == 403
    assert action(accounts["alex"], pid, "acceptance", {"accepted": True}).status_code == 200
    assert detail(accounts["alex"], expense_id)["proposals"][0]["status"] == "EXECUTED"


@pytest.mark.parametrize("cause", ["waiver", "resolve", "withdraw", "refuse", "author_decline", "proposal_withdraw"])
def test_terminal_paths_cancel_unexecuted_proposals_without_adjusting_cash(accounts, cause):
    _, expense_id, shares, dispute_id, terms = fixture(accounts)
    pid = publish(accounts, dispute_id, terms).json()["id"]
    if cause == "waiver":
        assert waive(accounts["sam"], shares["Alex"]["id"], 100).status_code == 201
        expected = "SUPERSEDED"
    elif cause in ("resolve", "withdraw"):
        revision = alex_share(accounts["alex"], expense_id)["active_dispute_revision"]
        assert close(accounts["alex"], dispute_id, cause, revision).status_code == 200
        expected = "CANCELLED"
    elif cause == "refuse":
        assert action(accounts["casey"], pid, "consents", {"accepted": False}).status_code == 201
        expected = "CONSENT_REFUSED"
    elif cause == "author_decline":
        assert action(accounts["alex"], pid, "acceptance", {"accepted": False}).status_code == 200
        expected = "CANCELLED"
    else:
        assert action(accounts["sam"], pid, "withdraw").status_code == 200
        expected = "WITHDRAWN"
    current = detail(accounts["alex"], expense_id)
    assert current["proposals"][0]["status"] == expected
    assert current["shares"][0]["confirmed_minor"] == 1800
    assert action(accounts["casey"], pid, "consents", {"accepted": True}).status_code == 409


def test_invalid_terms_roles_replay_and_transaction_rollback(accounts, settings, monkeypatch):
    _, expense_id, _, dispute_id, terms = fixture(accounts)
    before = detail(accounts["alex"], expense_id)
    for invalid in (terms[:1], [terms[0], terms[0]], [*terms[:2]], [dict(terms[0], delta_minor=-800), dict(terms[1], delta_minor=800)]):
        assert publish(accounts, dispute_id, invalid).status_code == 422
    assert write(accounts["casey"], f"/api/disputes/{dispute_id}/proposals", {"reason": "Unauthorized", "terms": terms}).status_code == 403
    assert detail(accounts["alex"], expense_id) == before
    key = uuid4().hex
    saved = publish(accounts, dispute_id, terms, key=key)
    pid = saved.json()["id"]
    assert publish(accounts, dispute_id, terms, key=key).json() == saved.json()
    assert publish(accounts, dispute_id, terms).status_code == 409
    assert action(accounts["alex"], pid, "consents", {"accepted": True}).status_code == 403
    assert action(accounts["alex"], pid, "withdraw").status_code == 403
    voting(accounts, pid)
    action(accounts["casey"], pid, "consents", {"accepted": True})
    action(accounts["jordan"], pid, "consents", {"accepted": True})
    before = detail(accounts["alex"], expense_id)
    original = ledger.audit

    def fail(*args):
        original(*args)
        if args[3] == "PROPOSAL_EXECUTED":
            raise RuntimeError("Injected execution failure")

    key = uuid4().hex
    with monkeypatch.context() as patch:
        patch.setattr(ledger, "audit", fail)
        with pytest.raises(RuntimeError, match="Injected"):
            action(accounts["alex"], pid, "acceptance", {"accepted": True}, key=key)
    assert detail(accounts["alex"], expense_id) == before
    assert action(accounts["alex"], pid, "acceptance", {"accepted": True}, key=key).status_code == 200
    assert action(accounts["alex"], pid, "acceptance", {"accepted": True}, key=key).status_code == 200
    with connect(settings.database_url) as db, db.cursor() as cur:
        cur.execute("SELECT count(*) AS total FROM financial_adjustments WHERE proposal_id=%s", (pid,))
        assert cur.fetchone()["total"] == 1


def test_changed_balance_cancels_exact_terms_instead_of_resizing(accounts):
    _, expense_id, shares, dispute_id, terms = fixture(accounts)
    pid = publish(accounts, dispute_id, terms).json()["id"]
    payment_id = report(accounts["alex"], shares["Alex"]["id"], 300).json()["id"]
    assert confirm(accounts["sam"], payment_id, 300).status_code == 200
    voting(accounts, pid)
    for name in ("casey", "jordan"):
        action(accounts[name], pid, "consents", {"accepted": True})
    action(accounts["alex"], pid, "acceptance", {"accepted": True})
    current = detail(accounts["sam"], expense_id)
    assert current["proposals"][0]["status"] == "CANCELLED"
    assert [s["outstanding_minor"] for s in current["shares"]] == [400, 2500, 2500]


def test_concurrent_final_acceptance_and_waiver_do_not_execute_stale_terms(accounts, settings):
    _, expense_id, shares, dispute_id, terms = fixture(accounts)
    pid = publish(accounts, dispute_id, terms).json()["id"]
    voting(accounts, pid)
    for name in ("casey", "jordan"):
        action(accounts[name], pid, "consents", {"accepted": True})
    barrier = Barrier(2)

    def send(kind):
        name = "alex" if kind == "accept" else "sam"
        with TestClient(create_app(settings), base_url=ORIGIN, cookies={COOKIE: accounts[name].cookies[COOKIE]}) as client:
            barrier.wait(timeout=10)
            return action(client, pid, "acceptance", {"accepted": True}) if kind == "accept" else waive(client, shares["Alex"]["id"], 300)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(send, ["accept", "waiver"]))
    current = detail(accounts["alex"], expense_id)
    status = current["proposals"][0]["status"]
    if status == "EXECUTED":
        assert sorted(r.status_code for r in results) == [200, 422]
        assert current["shares"][0]["outstanding_minor"] == 200
    else:
        assert status == "SUPERSEDED" and sorted(r.status_code for r in results) == [201, 409]
        assert current["shares"][0]["outstanding_minor"] == 400
