from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier, Event, local
from uuid import uuid4

import psycopg2
import pytest
from fastapi.testclient import TestClient

from roomsync import adjustments, disputes, groups, ledger
from roomsync.auth import COOKIE
from roomsync.db import connect, migrate
from roomsync.http import create_app
from roomsync.setup import seed_member
from tests.support import PASSWORDS, mock_settings, temporary_schema
from tests.test_slice_one import ORIGIN, detail, write
from tests.test_slice_two import accounts, settings, confirm, group, ids, publish, report, users
from tests.test_recipient_waivers import alex_share, waive, walkthrough


def opening(client, share_id, amount=500, *, key=None):
    return write(client, f"/api/shares/{share_id}/disputes", {"amount_minor": amount, "reason": "Please review this charge."}, key=key)


def reply(client, dispute_id, body="Recorded explanation", *, key=None):
    return write(client, f"/api/disputes/{dispute_id}/responses", {"body": body}, key=key)


def close(client, dispute_id, kind, revision=None, *, key=None):
    return write(client, f"/api/disputes/{dispute_id}/{kind}",
                 {"outcome_revision": revision} if kind == "resolve" else {}, key=key)


def scenario(accounts):
    group_id, expense_id, shares = walkthrough(accounts)
    share_id = shares["Alex"]["id"]
    thread_id = opening(accounts["alex"], share_id).json()["id"]
    assert reply(accounts["sam"], thread_id, "First explanation").status_code == 201
    assert reply(accounts["alex"], thread_id, "Recorded reply").status_code == 201
    assert waive(accounts["sam"], share_id, 300).status_code == 201
    return group_id, expense_id, share_id, thread_id


def test_debtor_resolves_at_four_dollars_then_creates_and_withdraws_linked_thread(accounts):
    _, expense_id, share_id, first_id = scenario(accounts)
    alex, sam = accounts["alex"], accounts["sam"]
    before = detail(alex, expense_id)
    share = alex_share(alex, expense_id)
    assert (share["confirmed_minor"], share["waived_minor"], share["outstanding_minor"], share["dispute"]["status"]) == (1800, 300, 400, "OPEN")
    resolved = close(alex, first_id, "resolve", share["active_dispute_revision"])
    assert resolved.status_code == 200 and resolved.json()["status"] == "RESOLVED"
    closed = alex_share(alex, expense_id)
    assert (closed["confirmed_minor"], closed["waived_minor"], closed["outstanding_minor"]) == (1800, 300, 400)
    assert closed["payments"] == share["payments"] and closed["waivers"] == share["waivers"]
    assert closed["active_dispute_id"] is None and closed["active_dispute_revision"] is None
    first = closed["disputes"][0]
    assert first["id"] == first_id and first["responses"] == share["dispute"]["responses"]
    assert first["lifecycle_event"]["actor_id"] == ids(accounts)["alex"]
    assert first["lifecycle_event"]["outcome"]["outstanding_minor"] == 400
    for client in (alex, sam):
        assert reply(client, first_id).status_code == 409
    assert opening(alex, share_id, 401).status_code == 422
    second_id = opening(alex, share_id, 400).json()["id"]
    assert opening(alex, share_id, 1).status_code == 409
    assert reply(sam, second_id, "Second thread explanation").status_code == 201
    assert close(alex, second_id, "withdraw").status_code == 200
    for client in accounts.values():
        history = alex_share(client, expense_id)
        assert [(d["id"], d["status"]) for d in history["disputes"]] == [(first_id, "RESOLVED"), (second_id, "WITHDRAWN")]
        assert history["disputes"][1]["previous_dispute_id"] == first_id
        assert history["disputes"][0]["previous_dispute_id"] is None
        assert (history["confirmed_minor"], history["waived_minor"], history["outstanding_minor"]) == (1800, 300, 400)
        assert history["waivers"] == share["waivers"]
    after = detail(alex, expense_id)
    assert after["allocations"] == before["allocations"] and after["outstanding_minor"] == 5400
    assert after["status"] == "OPEN"


@pytest.mark.parametrize("kind", ["resolve", "withdraw"])
def test_lifecycle_roles_origin_idempotency_and_access_loss(accounts, settings, kind):
    group_id, expense_id, _, thread_id = scenario(accounts)
    alex = accounts["alex"]
    revision = alex_share(alex, expense_id)["active_dispute_revision"]
    key = uuid4().hex
    for name in ("sam", "casey", "jordan"):
        assert close(accounts[name], thread_id, kind, revision).status_code == 403
    with TestClient(create_app(settings), base_url=ORIGIN) as anonymous:
        assert close(anonymous, thread_id, kind, revision).status_code == 401
    path = f"/api/disputes/{thread_id}/{kind}"
    body = {"outcome_revision": revision} if kind == "resolve" else {}
    assert alex.post(path, json=body, headers={"Origin": "https://other.example", "Idempotency-Key": key}).status_code == 403
    saved = close(alex, thread_id, kind, revision, key=key)
    assert saved.status_code == 200
    assert close(alex, thread_id, kind, revision, key=key).json() == saved.json()
    assert close(alex, thread_id, kind, revision).status_code == 409
    assert close(alex, thread_id, "withdraw" if kind == "resolve" else "resolve", revision, key=key).status_code == 409
    with connect(settings.database_url) as db, db.cursor() as cur:
        cur.execute("DELETE FROM group_memberships WHERE group_id = %s AND member_id = %s", (group_id, ids(accounts)["alex"]))
    assert close(alex, thread_id, kind, revision, key=key).status_code == 404


def test_retry_of_saved_reply_and_opening_does_not_mutate_closed_history(accounts):
    _, expense_id, share_id, thread_id = scenario(accounts)
    alex, sam = accounts["alex"], accounts["sam"]
    key = uuid4().hex
    saved = reply(sam, thread_id, key=key)
    revision = alex_share(alex, expense_id)["active_dispute_revision"]
    close_key = uuid4().hex
    closed = close(alex, thread_id, "resolve", revision, key=close_key)
    assert reply(sam, thread_id, key=key).json() == saved.json()
    assert reply(sam, thread_id).status_code == 409
    second = opening(alex, share_id, 100).json()["id"]
    assert close(alex, thread_id, "resolve", revision, key=close_key).json() == closed.json()
    assert alex_share(alex, expense_id)["active_dispute_id"] == second


@pytest.mark.parametrize("change", ["reply", "waiver", "payment"])
def test_resolve_requires_the_current_recorded_outcome(accounts, change):
    _, expense_id, share_id, thread_id = scenario(accounts)
    old_revision = alex_share(accounts["alex"], expense_id)["active_dispute_revision"]
    if change == "reply":
        assert reply(accounts["sam"], thread_id, "New outcome explanation").status_code == 201
    elif change == "waiver":
        assert waive(accounts["sam"], share_id, 100).status_code == 201
    else:
        assert report(accounts["alex"], share_id, 100).status_code == 201
    before = detail(accounts["alex"], expense_id)
    assert close(accounts["alex"], thread_id, "resolve", old_revision).status_code == 409
    assert detail(accounts["alex"], expense_id) == before
    current = alex_share(accounts["alex"], expense_id)["active_dispute_revision"]
    assert current != old_revision
    assert close(accounts["alex"], thread_id, "resolve", current).status_code == 200


@pytest.mark.parametrize("kind", ["resolve", "withdraw"])
def test_lifecycle_event_index_audit_and_key_roll_back_together(accounts, settings, monkeypatch, kind):
    _, expense_id, _, thread_id = scenario(accounts)
    before = detail(accounts["alex"], expense_id)
    revision = alex_share(accounts["alex"], expense_id)["active_dispute_revision"]
    audit = ledger.audit

    def fail(*args):
        audit(*args)
        raise RuntimeError("Injected lifecycle failure")

    key = uuid4().hex
    with monkeypatch.context() as failure:
        failure.setattr(ledger, "audit", fail)
        with pytest.raises(RuntimeError, match="Injected lifecycle failure"):
            close(accounts["alex"], thread_id, kind, revision, key=key)
    assert detail(accounts["alex"], expense_id) == before
    with connect(settings.database_url) as db, db.cursor() as cur:
        cur.execute("SELECT 1 FROM dispute_lifecycle_events WHERE dispute_id = %s", (thread_id,))
        assert cur.fetchone() is None
        cur.execute("SELECT 1 FROM open_disputes WHERE dispute_id = %s", (thread_id,))
        assert cur.fetchone() is not None
        cur.execute("SELECT 1 FROM idempotency_records WHERE request_key = %s", (key,))
        assert cur.fetchone() is None
    assert close(accounts["alex"], thread_id, kind, revision, key=key).status_code == 200


@pytest.mark.parametrize("same_key", [False, True])
def test_concurrent_linked_creation_has_one_open_thread(accounts, settings, same_key):
    _, expense_id, share_id, first_id = scenario(accounts)
    assert close(accounts["alex"], first_id, "withdraw").status_code == 200
    barrier = Barrier(2)
    key = uuid4().hex

    def send(_):
        with TestClient(create_app(settings), base_url=ORIGIN, cookies={COOKIE: accounts["alex"].cookies[COOKIE]}) as client:
            barrier.wait(timeout=10)
            return opening(client, share_id, 100, key=key if same_key else None)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(send, range(2)))
    assert sorted(r.status_code for r in results) == ([201, 201] if same_key else [201, 409])
    if same_key:
        assert results[0].json() == results[1].json()
    threads = alex_share(accounts["alex"], expense_id)["disputes"]
    assert len(threads) == 2 and sum(t["status"] == "OPEN" for t in threads) == 1
    assert threads[-1]["previous_dispute_id"] == first_id


@pytest.mark.parametrize("kind", ["resolve", "withdraw"])
@pytest.mark.parametrize("first_kind", ["reply", "close"])
def test_reply_and_closure_obey_both_share_lock_orders(accounts, settings, monkeypatch, kind, first_kind):
    _, expense_id, _, thread_id = scenario(accounts)
    revision = alex_share(accounts["alex"], expense_id)["active_dispute_revision"]
    first_locked, second_attempted, release = Event(), Event(), Event()
    context = local()
    lock, respond, finish = ledger.locked_balance, disputes.add_response, disputes.close_dispute

    def marked_reply(*args):
        context.kind = "reply"
        return respond(*args)

    def marked_close(*args):
        context.kind = "close"
        return finish(*args)

    def gated(cur, target):
        if context.kind != first_kind:
            second_attempted.set()
        balance = lock(cur, target)
        if context.kind == first_kind:
            first_locked.set()
            assert release.wait(10)
        return balance

    monkeypatch.setattr(disputes, "add_response", marked_reply)
    monkeypatch.setattr(disputes, "close_dispute", marked_close)
    monkeypatch.setattr(ledger, "locked_balance", gated)

    def send(action):
        name = "sam" if action == "reply" else "alex"
        with TestClient(create_app(settings), base_url=ORIGIN, cookies={COOKIE: accounts[name].cookies[COOKIE]}) as client:
            return reply(client, thread_id, "Concurrent explanation") if action == "reply" else close(client, thread_id, kind, revision)

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(send, first_kind)
        try:
            assert first_locked.wait(10)
            other = "close" if first_kind == "reply" else "reply"
            second = pool.submit(send, other)
            assert second_attempted.wait(10)
        finally:
            release.set()
        results = {first_kind: first.result(timeout=15), other: second.result(timeout=15)}
    assert results["reply"].status_code == (201 if first_kind == "reply" else 409)
    assert results["close"].status_code == (409 if first_kind == "reply" and kind == "resolve" else 200)
    share = alex_share(accounts["alex"], expense_id)
    assert len(share["disputes"][0]["responses"]) == (3 if first_kind == "reply" else 2)
    assert (share["confirmed_minor"], share["waived_minor"], share["outstanding_minor"]) == (1800, 300, 400)


def test_concurrent_resolve_and_withdraw_produce_one_terminal_event(accounts, settings):
    _, expense_id, _, thread_id = scenario(accounts)
    revision = alex_share(accounts["alex"], expense_id)["active_dispute_revision"]
    barrier = Barrier(2)

    def send(kind):
        with TestClient(create_app(settings), base_url=ORIGIN, cookies={COOKIE: accounts["alex"].cookies[COOKIE]}) as client:
            barrier.wait(timeout=10)
            return close(client, thread_id, kind, revision)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(send, ["resolve", "withdraw"]))
    assert sorted(r.status_code for r in results) == [200, 409]
    share = alex_share(accounts["alex"], expense_id)
    assert share["active_dispute_id"] is None and share["disputes"][0]["lifecycle_event"] is not None


def test_zero_balance_keeps_open_thread_but_cannot_create_another(accounts):
    _, expense_id, share_id, thread_id = scenario(accounts)
    assert waive(accounts["sam"], share_id, 400).status_code == 201
    share = alex_share(accounts["alex"], expense_id)
    assert share["status"] == "SETTLED" and share["dispute"]["status"] == "OPEN"
    assert opening(accounts["alex"], share_id, 1).status_code == 409
    assert reply(accounts["sam"], thread_id).status_code == 201
    revision = alex_share(accounts["alex"], expense_id)["active_dispute_revision"]
    assert close(accounts["alex"], thread_id, "resolve", revision).status_code == 200
    assert opening(accounts["alex"], share_id, 1).status_code == 409
    assert alex_share(accounts["alex"], expense_id)["disputes"][0]["status"] == "RESOLVED"


def test_database_open_index_and_lifecycle_history_are_protected(accounts, settings):
    _, expense_id, share_id, thread_id = scenario(accounts)
    with pytest.raises(psycopg2.Error) as duplicate:
        with connect(settings.database_url) as db, db.cursor() as cur:
            cur.execute("""INSERT INTO disputes (share_id, opened_by, claimed_minor, outstanding_at_open_minor, reason)
                           VALUES (%s, %s, 100, 400, 'Duplicate Open')""", (share_id, ids(accounts)["alex"]))
    assert duplicate.value.pgcode == "23505"
    assert close(accounts["alex"], thread_id, "withdraw").status_code == 200
    before = detail(accounts["alex"], expense_id)
    for statement in (
        "UPDATE dispute_lifecycle_events SET kind = kind",
        "DELETE FROM dispute_lifecycle_events",
        "TRUNCATE dispute_lifecycle_events CASCADE",
        "DELETE FROM open_disputes",
        "TRUNCATE open_disputes",
    ):
        with pytest.raises(psycopg2.Error) as immutable:
            with connect(settings.database_url) as db, db.cursor() as cur:
                cur.execute(statement)
        assert immutable.value.pgcode == "55000"
    assert detail(accounts["alex"], expense_id) == before


def test_pending_invitee_and_outsider_cannot_read_or_write_lifecycle(accounts):
    group_id = group(accounts, "Lifecycle access isolation", ("sam",), pending=("casey",))
    members = ids(accounts)
    expense_id = publish(accounts["sam"], group_id, [members["sam"], members["alex"]], total=6000).json()["id"]
    share = alex_share(accounts["alex"], expense_id)
    thread_id = opening(accounts["alex"], share["id"]).json()["id"]
    revision = alex_share(accounts["alex"], expense_id)["active_dispute_revision"]
    before = detail(accounts["alex"], expense_id)
    for name in ("casey", "jordan"):
        client = accounts[name]
        assert client.get(f"/api/expenses/{expense_id}").status_code == 404
        assert opening(client, share["id"]).status_code == 404
        assert reply(client, thread_id).status_code == 404
        for kind in ("resolve", "withdraw"):
            assert close(client, thread_id, kind, revision).status_code == 404
    assert detail(accounts["alex"], expense_id) == before


@pytest.mark.parametrize("kind", ["resolve", "withdraw"])
def test_concurrent_same_key_closure_replays_one_event(accounts, settings, kind):
    _, expense_id, _, thread_id = scenario(accounts)
    revision = alex_share(accounts["alex"], expense_id)["active_dispute_revision"]
    barrier = Barrier(2)
    key = uuid4().hex

    def send(_):
        with TestClient(create_app(settings), base_url=ORIGIN, cookies={COOKIE: accounts["alex"].cookies[COOKIE]}) as client:
            barrier.wait(timeout=10)
            return close(client, thread_id, kind, revision, key=key)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(send, range(2)))
    assert [r.status_code for r in results] == [200, 200]
    assert results[0].json() == results[1].json()
    view = detail(accounts["alex"], expense_id)
    assert len([a for a in view["audit"] if a["kind"] == ("DISPUTE_RESOLVED" if kind == "resolve" else "DISPUTE_WITHDRAWN")]) == 1
    assert len(alex_share(accounts["alex"], expense_id)["disputes"]) == 1


def test_migration_preserves_old_waivers_threads_and_private_pending_payments():
    with temporary_schema() as dsn:
        with connect(dsn) as db, db.cursor() as cur:
            cur.execute("CREATE TABLE schema_migrations (name text PRIMARY KEY)")
            folder = Path(__file__).resolve().parents[1] / "roomsync/migrations"
            for name in ("001_slice_one.sql", "002_group_expenses.sql", "003_share_disputes.sql", "004_recipient_waivers.sql"):
                cur.execute((folder / name).read_text(encoding="utf-8"))
                cur.execute("INSERT INTO schema_migrations VALUES (%s)", (name,))
            for name, password in PASSWORDS.items():
                seed_member(cur, name, name.capitalize(), password)
            cur.execute("SELECT username, id FROM members")
            members = {m["username"]: m["id"] for m in cur.fetchall()}
            cur.execute("INSERT INTO groups (name,creator_id) VALUES ('Pre-lifecycle group',%s) RETURNING id", (members["alex"],))
            group_id = cur.fetchone()["id"]
            for name in ("alex", "sam", "casey", "jordan"):
                cur.execute("INSERT INTO group_memberships VALUES (%s, %s, 'active')", (group_id, members[name]))
            expense_id = ledger.create_group_expense(cur, group_id, members["sam"], "Original food", 10000, list(members.values()), "PAYER")["id"]
            cur.execute("SELECT * FROM payable_shares WHERE expense_id = %s AND debtor_id = %s", (expense_id, members["alex"]))
            share = cur.fetchone()
            payment = ledger.report_payment(cur, share, members["alex"], 1800)
            ledger.decide_payment(cur, {**payment, "share_id": share["id"], "expense_id": expense_id, "amount_minor": 1800}, members["sam"], amount_minor=1800)
            cur.execute("""INSERT INTO disputes (share_id, opened_by, claimed_minor, outstanding_at_open_minor, reason)
                           VALUES (%s, %s, 500, 700, 'Preserve original claim') RETURNING id""", (share["id"], members["alex"]))
            thread_id = cur.fetchone()["id"]
            cur.execute("INSERT INTO dispute_responses (dispute_id, author_id, body) VALUES (%s, %s, 'Original response')", (thread_id, members["sam"]))
            cur.execute("""INSERT INTO financial_adjustments (expense_id,kind,authorized_by,reason)
                           VALUES (%s,'WAIVER',%s,'Original waiver') RETURNING id""", (expense_id,members["sam"]))
            adjustment_id = cur.fetchone()["id"]
            cur.execute("INSERT INTO share_adjustments VALUES (%s,%s,%s,-300)", (adjustment_id,share["id"],expense_id))
            ledger.audit(cur,expense_id,members["sam"],"SHARE_WAIVED",{"adjustment_id":adjustment_id})
            legacy_id = ledger.create_expense(cur, members["alex"], "Legacy pending", 6000)["id"]
            cur.execute("SELECT * FROM payable_shares WHERE expense_id = %s", (legacy_id,))
            legacy_share = cur.fetchone()
            pending_id = ledger.report_payment(cur, legacy_share, members["sam"], 500)["id"]
            tables = ("expenses", "expense_allocations", "payable_shares", "payments", "payment_decisions", "audit_events",
                      "idempotency_records", "disputes", "dispute_responses", "financial_adjustments", "share_adjustments")
            columns = {"disputes":"id, share_id, opened_by, claimed_minor, outstanding_at_open_minor, reason, created_at",
                       "financial_adjustments":"id, expense_id, kind, authorized_by, reason, created_at"}
            queries = {table: f"SELECT {columns.get(table, '*')} FROM {table} ORDER BY 1, 2" for table in tables}
            snapshots = {}
            for table, query in queries.items():
                cur.execute(query)
                snapshots[table] = cur.fetchall()
        with connect(dsn) as db, db.cursor() as cur:
            migrate(db)
            migrate(db)
            for table, query in queries.items():
                cur.execute(query)
                assert cur.fetchall() == snapshots[table]
            cur.execute("SELECT count(*) AS total FROM dispute_lifecycle_events")
            assert cur.fetchone()["total"] == 0
        with users(create_app(mock_settings(dsn, ORIGIN))) as clients:
            current = alex_share(clients["alex"], expense_id)
            assert (current["confirmed_minor"], current["waived_minor"], current["outstanding_minor"]) == (1800, 300, 400)
            assert current["dispute"]["id"] == thread_id and current["dispute"]["responses"][0]["body"] == "Original response"
            assert close(clients["alex"], thread_id, "resolve", current["active_dispute_revision"]).status_code == 200
            successor_id = opening(clients["alex"], share["id"], 400).json()["id"]
            assert alex_share(clients["alex"], expense_id)["disputes"][-1]["previous_dispute_id"] == thread_id
            legacy = detail(clients["sam"], legacy_id)
            assert confirm(clients["alex"], pending_id, 500).status_code == 200
            legacy_thread = opening(clients["sam"], legacy_share["id"], 100).json()["id"]
            assert close(clients["sam"], legacy_thread, "withdraw").status_code == 200
            for name in ("casey", "jordan"):
                assert clients[name].get(f"/api/expenses/{legacy_id}").status_code == 404
                assert close(clients[name], legacy_thread, "withdraw").status_code == 404
            assert successor_id != thread_id and legacy["shares"][0]["payment_pending"]
