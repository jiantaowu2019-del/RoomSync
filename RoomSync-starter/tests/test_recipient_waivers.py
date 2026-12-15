from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier, Event, local
from uuid import uuid4

import psycopg2
import pytest
from fastapi.testclient import TestClient

from roomsync import adjustments, disputes, ledger
from roomsync.auth import COOKIE
from roomsync.db import connect, migrate
from roomsync.http import create_app
from roomsync.setup import seed_member
from tests.support import PASSWORDS, mock_settings, temporary_schema
from tests.test_slice_one import ORIGIN, detail, write
from tests.test_slice_two import accounts, settings, confirm, group, ids, publish, report, users


def walkthrough(accounts):
    group_id = group(accounts, "Recipient waiver", ("sam", "casey", "jordan"))
    expense_id = publish(accounts["sam"], group_id, list(ids(accounts).values()), total=10000).json()["id"]
    shares = {s["debtor"]: s for s in detail(accounts["alex"], expense_id)["shares"]}
    payment_id = report(accounts["alex"], shares["Alex"]["id"], 1800).json()["id"]
    assert confirm(accounts["sam"], payment_id, 1800).status_code == 200
    return group_id, expense_id, shares


def waive(client, share_id, amount=500, reason="Recipient agrees to give up this amount.", *, key=None):
    return write(client, f"/api/shares/{share_id}/waivers", {"amount_minor": amount, "reason": reason}, key=key)


def alex_share(client, expense_id):
    return next(s for s in detail(client, expense_id)["shares"] if s["debtor"] == "Alex")


def test_waiver_keeps_cash_allocations_and_open_dispute_independent(accounts):
    _, expense_id, shares = walkthrough(accounts)
    alex, sam = accounts["alex"], accounts["sam"]
    share_id = shares["Alex"]["id"]
    opened = write(alex, f"/api/shares/{share_id}/disputes", {"amount_minor": 500, "reason": "Please waive this $5 portion."})
    thread_id = opened.json()["id"]
    for text in ("First explanation", "Second explanation"):
        assert write(sam, f"/api/disputes/{thread_id}/responses", {"body": text}).status_code == 201
    original = detail(alex, expense_id)
    claim = alex_share(alex, expense_id)["dispute"]
    waived = waive(sam, share_id)
    assert waived.status_code == 201
    expense = detail(alex, expense_id)
    share = alex_share(alex, expense_id)
    assert (share["amount_minor"], share["confirmed_minor"], share["waived_minor"], share["outstanding_minor"]) == (2500, 1800, 500, 200)
    assert share["dispute"] == claim and claim["status"] == "OPEN"
    assert share["status"] == "PARTIALLY_SETTLED"
    assert expense["allocations"] == original["allocations"]
    assert (expense["total_minor"], expense["outstanding_minor"], expense["status"]) == (10000, 5200, "OPEN")
    assert {s["debtor"]: s["outstanding_minor"] for s in expense["shares"]} == {"Alex": 200, "Casey": 2500, "Jordan": 2500}
    for client in accounts.values():
        assert alex_share(client, expense_id)["waivers"][0]["id"] == waived.json()["id"]
    # Two waivers, two receipts and two replies must not multiply each other.
    assert waive(sam, share_id, 100).status_code == 201
    payment_id = report(alex, share_id, 100).json()["id"]
    assert confirm(sam, payment_id, 100).status_code == 200
    settled = alex_share(alex, expense_id)
    assert (settled["confirmed_minor"], settled["waived_minor"], settled["outstanding_minor"], settled["status"]) == (1900, 600, 0, "SETTLED")
    assert len(settled["payments"]) == len(settled["waivers"]) == len(settled["dispute"]["responses"]) == 2
    assert settled["dispute"] == claim
    assert write(alex, f"/api/disputes/{thread_id}/responses", {"body": "Still Open after settlement."}).status_code == 201
    assert waive(sam, share_id, 1).status_code == 409


def test_waiver_authorization_origin_and_replay_after_access_loss(accounts, settings):
    group_id = group(accounts, "Private waiver", ("sam",), pending=("casey",))
    members = ids(accounts)
    expense_id = publish(accounts["sam"], group_id, [members["alex"], members["sam"]], total=5000).json()["id"]
    share_id = alex_share(accounts["alex"], expense_id)["id"]
    path = f"/api/shares/{share_id}/waivers"
    body = {"amount_minor": 500, "reason": "Authorized waiver"}
    with TestClient(create_app(settings), base_url=ORIGIN) as anonymous:
        assert write(anonymous, path, body).status_code == 401
    assert waive(accounts["alex"], share_id).status_code == 403  # Creator/debtor is not recipient.
    for name in ("casey", "jordan"):
        assert waive(accounts[name], share_id).status_code == 404
        assert accounts[name].get(f"/api/expenses/{expense_id}").status_code == 404
    assert accounts["sam"].post(path, json=body, headers={"Origin": "https://other.example", "Idempotency-Key": uuid4().hex}).status_code == 403
    key = uuid4().hex
    assert write(accounts["sam"], path, body, key=key).status_code == 201
    with connect(settings.database_url) as db, db.cursor() as cur:
        cur.execute("DELETE FROM group_memberships WHERE group_id = %s AND member_id = %s", (group_id, members["sam"]))
    assert write(accounts["sam"], path, body, key=key).status_code == 404


def test_invalid_waivers_leave_all_financial_history_unchanged(accounts):
    _, expense_id, shares = walkthrough(accounts)
    sam = accounts["sam"]
    share_id = shares["Alex"]["id"]
    before = detail(sam, expense_id)
    for amount in (0, -1, 701, 0.5, True, "500", 9007199254740992):
        assert waive(sam, share_id, amount).status_code == 422
    for reason in (" ", "\x00", "x" * 501):
        assert waive(sam, share_id, reason=reason).status_code == 422
    assert write(sam, f"/api/shares/{share_id}/waivers", {"amount_minor": 100, "reason": "Valid", "authorized_by": 1}).status_code == 422
    assert detail(sam, expense_id) == before
    assert waive(sam, share_id, 1).status_code == 201
    assert alex_share(sam, expense_id)["outstanding_minor"] == 699


def test_safe_retry_after_full_waiver_and_independent_equal_amounts(accounts):
    _, expense_id, shares = walkthrough(accounts)
    sam = accounts["sam"]
    share_id = shares["Alex"]["id"]
    key = uuid4().hex
    first = waive(sam, share_id, 100, key=key)
    assert first.status_code == 201
    assert waive(sam, share_id, 100, key=key).json() == first.json()
    assert waive(sam, share_id, 200, key=key).status_code == 409
    assert waive(sam, share_id, 100, reason="Changed reason", key=key).status_code == 409
    second = waive(sam, share_id, 100)
    assert second.status_code == 201 and second.json()["id"] != first.json()["id"]
    final_key = uuid4().hex
    final = waive(sam, share_id, 500, key=final_key)
    assert final.status_code == 201
    assert waive(sam, share_id, 500, key=final_key).json() == final.json()
    share = alex_share(sam, expense_id)
    assert (share["confirmed_minor"], share["waived_minor"], share["outstanding_minor"]) == (1800, 700, 0)
    assert len(share["waivers"]) == 3
    assert sum(e["kind"] == "SHARE_WAIVED" for e in detail(sam, expense_id)["audit"]) == 3


def test_pending_report_is_preserved_when_waiver_makes_it_too_large(accounts):
    _, expense_id, shares = walkthrough(accounts)
    share_id = shares["Alex"]["id"]
    payment_id = report(accounts["alex"], share_id, 700).json()["id"]
    assert waive(accounts["sam"], share_id).status_code == 201
    assert confirm(accounts["sam"], payment_id, 700).status_code == 422
    share = alex_share(accounts["sam"], expense_id)
    assert (share["confirmed_minor"], share["pending_minor"], share["outstanding_minor"]) == (1800, 700, 200)
    assert write(accounts["sam"], f"/api/payments/{payment_id}/reject", {"reason": "Review the reduced balance; do not send money again."}).status_code == 200
    assert alex_share(accounts["sam"], expense_id)["outstanding_minor"] == 200


def test_full_waiver_without_payment_never_creates_confirmed_cash(accounts):
    _, expense_id, shares = walkthrough(accounts)
    share_id = shares["Casey"]["id"]
    assert waive(accounts["sam"], share_id, 2500).status_code == 201
    share = next(s for s in detail(accounts["casey"], expense_id)["shares"] if s["id"] == share_id)
    assert (share["confirmed_minor"], share["waived_minor"], share["outstanding_minor"], share["status"]) == (0, 2500, 0, "SETTLED")
    assert share["payments"] == []
    assert waive(accounts["sam"], share_id, 1).status_code == 409


def test_adjustment_lines_enforce_amount_and_expense_relationships(accounts, settings):
    group_id, expense_id, shares = walkthrough(accounts)
    adjustment_id = waive(accounts["sam"], shares["Alex"]["id"]).json()["id"]
    other_id = publish(accounts["sam"], group_id, list(ids(accounts).values()), total=10000).json()["id"]
    other_share = alex_share(accounts["sam"], other_id)["id"]
    for target, parent_expense, delta, error_code in (
        (other_share, other_id, -1, "23503"),
        (shares["Casey"]["id"], expense_id, 0, "23514"),
        (shares["Casey"]["id"], expense_id, 1, "23514"),
        (shares["Alex"]["id"], expense_id, -1, "23505"),
    ):
        with pytest.raises(psycopg2.Error) as failure:
            with connect(settings.database_url) as db, db.cursor() as cur:
                cur.execute("""
                    INSERT INTO share_adjustments (adjustment_id, share_id, expense_id, delta_minor)
                    VALUES (%s, %s, %s, %s)
                """, (adjustment_id, target, parent_expense, delta))
        assert failure.value.pgcode == error_code
    assert alex_share(accounts["sam"], expense_id)["outstanding_minor"] == 200
    assert alex_share(accounts["sam"], other_id)["outstanding_minor"] == 2500


def test_adjustment_audit_and_idempotency_roll_back_together(accounts, settings, monkeypatch):
    _, expense_id, shares = walkthrough(accounts)
    before = detail(accounts["sam"], expense_id)
    append_audit = ledger.audit

    def fail(*args):
        append_audit(*args)
        raise RuntimeError("Injected waiver audit failure")

    key = uuid4().hex
    with monkeypatch.context() as failure:
        failure.setattr(ledger, "audit", fail)
        with pytest.raises(RuntimeError, match="Injected waiver audit failure"):
            waive(accounts["sam"], shares["Alex"]["id"], key=key)
    assert detail(accounts["sam"], expense_id) == before
    with connect(settings.database_url) as db, db.cursor() as cur:
        cur.execute("SELECT 1 FROM idempotency_records WHERE request_key = %s", (key,))
        assert cur.fetchone() is None
        for table in ("financial_adjustments", "share_adjustments"):
            cur.execute(f"SELECT 1 FROM {table} WHERE expense_id = %s", (expense_id,))
            assert cur.fetchone() is None
    assert waive(accounts["sam"], shares["Alex"]["id"], key=key).status_code == 201


@pytest.mark.parametrize("same_key", [False, True])
def test_concurrent_waivers_cannot_spend_the_same_balance_twice(accounts, settings, same_key):
    _, expense_id, shares = walkthrough(accounts)
    barrier = Barrier(2)
    keys = [uuid4().hex, uuid4().hex]
    if same_key:
        keys[1] = keys[0]

    def send(key):
        with TestClient(create_app(settings), base_url=ORIGIN, cookies={COOKIE: accounts["sam"].cookies[COOKIE]}) as client:
            barrier.wait(timeout=10)
            return waive(client, shares["Alex"]["id"], key=key)

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(send, keys))
    assert sorted(r.status_code for r in results) == ([201, 201] if same_key else [201, 422])
    if same_key:
        assert results[0].json() == results[1].json()
    share = alex_share(accounts["sam"], expense_id)
    assert (share["waived_minor"], share["outstanding_minor"]) == (500, 200)
    assert len(share["waivers"]) == 1


@pytest.mark.parametrize("first_kind", ["waiver", "receipt"])
def test_receipt_and_waiver_follow_both_share_lock_orders(accounts, settings, monkeypatch, first_kind):
    _, expense_id, shares = walkthrough(accounts)
    share_id = shares["Alex"]["id"]
    payment_id = report(accounts["alex"], share_id, 700).json()["id"]
    first_locked, second_started = Event(), Event()
    context = local()
    locked_balance = ledger.locked_balance
    original_waive, original_decide = adjustments.waive, ledger.decide_payment

    def marked_waive(*args):
        context.kind = "waiver"
        return original_waive(*args)

    def marked_decide(*args, **kwargs):
        context.kind = "receipt"
        return original_decide(*args, **kwargs)

    def gate(cur, target):
        result = locked_balance(cur, target)
        if context.kind == first_kind:
            first_locked.set()
            assert second_started.wait(timeout=10)
        return result

    monkeypatch.setattr(ledger, "locked_balance", gate)
    monkeypatch.setattr(adjustments, "waive", marked_waive)
    monkeypatch.setattr(ledger, "decide_payment", marked_decide)

    def send(kind):
        if kind != first_kind:
            assert first_locked.wait(timeout=10)
            second_started.set()
        with TestClient(create_app(settings), base_url=ORIGIN, cookies={COOKIE: accounts["sam"].cookies[COOKIE]}) as client:
            return waive(client, share_id) if kind == "waiver" else confirm(client, payment_id, 700)

    with ThreadPoolExecutor(max_workers=2) as executor:
        waiver_result, receipt_result = list(executor.map(send, ["waiver", "receipt"]))
    share = alex_share(accounts["sam"], expense_id)
    if first_kind == "waiver":
        assert (waiver_result.status_code, receipt_result.status_code) == (201, 422)
        assert (share["confirmed_minor"], share["waived_minor"], share["outstanding_minor"]) == (1800, 500, 200)
    else:
        assert (waiver_result.status_code, receipt_result.status_code) == (409, 200)
        assert (share["confirmed_minor"], share["waived_minor"], share["outstanding_minor"]) == (2500, 0, 0)


@pytest.mark.parametrize("table,column", [("financial_adjustments", "reason"), ("share_adjustments", "delta_minor")])
@pytest.mark.parametrize("operation", ["UPDATE", "DELETE", "TRUNCATE"])
def test_waiver_facts_are_immutable(accounts, settings, table, column, operation):
    _, expense_id, shares = walkthrough(accounts)
    assert waive(accounts["sam"], shares["Alex"]["id"]).status_code == 201
    before = detail(accounts["sam"], expense_id)
    statement = (f"UPDATE {table} SET {column} = {column}" if operation == "UPDATE"
                 else f"DELETE FROM {table}" if operation == "DELETE" else f"TRUNCATE {table} CASCADE")
    with pytest.raises(psycopg2.Error) as failure:
        with connect(settings.database_url) as db, db.cursor() as cur:
            cur.execute(statement)
    assert failure.value.pgcode == "55000"
    assert detail(accounts["sam"], expense_id) == before


def test_upgrade_real_slice_three_a_preserves_records_and_legacy_access():
    with temporary_schema() as dsn:
        with connect(dsn) as db, db.cursor() as cur:
            cur.execute("CREATE TABLE schema_migrations (name text PRIMARY KEY)")
            folder = Path(__file__).resolve().parents[1] / "roomsync/migrations"
            for name in ("001_slice_one.sql", "002_group_expenses.sql", "003_share_disputes.sql"):
                cur.execute((folder / name).read_text(encoding="utf-8"))
                cur.execute("INSERT INTO schema_migrations VALUES (%s)", (name,))
            for name, password in PASSWORDS.items():
                seed_member(cur, name, name.capitalize(), password)
            cur.execute("SELECT username, id FROM members")
            members = {m["username"]: m["id"] for m in cur.fetchall()}
            records = {}
            for state in ("partial", "pending", "rejected", "settled", "one cent"):
                expense_id = ledger.create_expense(cur, members["alex"], state, 1 if state == "one cent" else 6000)["id"]
                records[state] = {"expense_id": expense_id}
                cur.execute("SELECT * FROM payable_shares WHERE expense_id = %s", (expense_id,))
                share = cur.fetchone()
                if share is None:
                    continue
                amount = 3000 if state == "settled" else 1000
                payment = ledger.report_payment(cur, share, members["sam"], amount)
                payment.update(share_id=share["id"], expense_id=expense_id, amount_minor=amount)
                records[state].update(share_id=share["id"], payment_id=payment["id"])
                if state in ("partial", "settled"):
                    ledger.decide_payment(cur, payment, members["alex"], amount_minor=amount)
                elif state == "rejected":
                    ledger.decide_payment(cur, payment, members["alex"], reason="Keep this original rejection.")
                if state == "partial":
                    # Seed the actual old schema, rather than running the new
                    # lifecycle-aware service before migration 005 exists.
                    cur.execute("""
                        INSERT INTO disputes (share_id, opened_by, claimed_minor, outstanding_at_open_minor, reason)
                        VALUES (%s, %s, 500, 2000, 'Legacy claim') RETURNING id
                    """, (share["id"], members["sam"]))
                    thread_id = cur.fetchone()["id"]
                    ledger.audit(cur, expense_id, members["sam"], "DISPUTE_OPENED", {"dispute_id": thread_id})
                    cur.execute("INSERT INTO dispute_responses (dispute_id, author_id, body) VALUES (%s, %s, 'Original reply')", (thread_id, members["alex"]))
                    ledger.audit(cur, expense_id, members["alex"], "DISPUTE_RESPONSE_ADDED", {"dispute_id": thread_id})
            tables = ("expenses", "expense_allocations", "payable_shares", "payments", "payment_decisions", "audit_events", "idempotency_records", "disputes", "dispute_responses")
            snapshots = {}
            for table in tables:
                columns = "id, share_id, opened_by, claimed_minor, outstanding_at_open_minor, reason, created_at" if table == "disputes" else "*"
                cur.execute(f"SELECT {columns} FROM {table} ORDER BY 1, 2")
                snapshots[table] = cur.fetchall()
        with connect(dsn) as db, db.cursor() as cur:
            migrate(db)
            migrate(db)
            for table in tables:
                columns = "id, share_id, opened_by, claimed_minor, outstanding_at_open_minor, reason, created_at" if table == "disputes" else "*"
                cur.execute(f"SELECT {columns} FROM {table} ORDER BY 1, 2")
                assert cur.fetchall() == snapshots[table]
        with users(create_app(mock_settings(dsn, ORIGIN))) as clients:
            partial = records["partial"]
            old = detail(clients["sam"], partial["expense_id"])["shares"][0]
            assert (old["confirmed_minor"], old["waived_minor"], old["outstanding_minor"]) == (1000, 0, 2000)
            assert waive(clients["alex"], partial["share_id"]).status_code == 201
            new = detail(clients["sam"], partial["expense_id"])["shares"][0]
            assert (new["confirmed_minor"], new["waived_minor"], new["outstanding_minor"]) == (1000, 500, 1500)
            assert new["dispute"] == old["dispute"]
            pending = records["pending"]
            assert confirm(clients["alex"], pending["payment_id"], 1000).status_code == 200
            assert detail(clients["sam"], records["one cent"]["expense_id"])["status"] == "SETTLED"
            for name in ("casey", "jordan"):
                assert waive(clients[name], partial["share_id"]).status_code == 404
                assert clients[name].get(f"/api/expenses/{partial['expense_id']}").status_code == 404
