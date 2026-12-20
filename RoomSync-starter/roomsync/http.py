import hashlib
import json
import secrets
import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, Header, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from psycopg2.extras import Json
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints
from fastapi.encoders import jsonable_encoder

from . import adjustments, disputes, groups, ledger, proposals, reminders, presentation
from .auth import COOKIE, SESSION_LIFETIME, authenticate, session_token_hash, viewer
from .config import Settings
from .db import connect

Money = Annotated[int, Field(strict=True, gt=0, le=9_007_199_254_740_991)]
ResourceId = Annotated[int, Field(gt=0, le=9_223_372_036_854_775_807)]
RequestKey = Annotated[str, Header(alias="Idempotency-Key", pattern=r"^[A-Za-z0-9_-]{1,128}$")]
NonBlankDescription = Annotated[str, StringConstraints(
    strip_whitespace=True, min_length=1, max_length=160, pattern=r"^[^\x00]+$",
)]
NonBlankReason = Annotated[str, StringConstraints(
    strip_whitespace=True, min_length=1, max_length=500, pattern=r"^[^\x00]+$",
)]
Statement = Annotated[str, StringConstraints(
    strip_whitespace=True, min_length=1, max_length=2000, pattern=r"^[^\x00]+$",
)]
DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Payload):
    username: Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[a-z0-9_-]+$")]
    password: Annotated[str, Field(min_length=1, max_length=256)]


class NewGroup(Payload):
    name: NonBlankDescription


class Invitation(Payload):
    username: Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[a-z0-9_-]+$")]


class JoinInvitation(Payload):
    invitation_id: Annotated[ResourceId, Field(strict=True)] | None = None


class NewExpense(Payload):
    description: NonBlankDescription
    total_minor: Money
    currency: Literal["USD"] = "USD"


class NewGroupExpense(NewExpense):
    participant_ids: list[Annotated[ResourceId, Field(strict=True)]]
    remainder_policy: Literal["PAYER", "EVEN"] = "PAYER"


class Amount(Payload):
    amount_minor: Money


class Rejection(Payload):
    reason: NonBlankReason


class NewWaiver(Amount):
    reason: NonBlankReason


class NewDispute(Payload):
    amount_minor: Money
    reason: Statement


class DisputeResponse(Payload):
    body: Statement


class DisputeResolution(Payload):
    outcome_revision: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class ProposalTerm(Payload):
    share_id: Annotated[ResourceId, Field(strict=True)]
    delta_minor: Annotated[int, Field(strict=True, ge=-9007199254740991, le=9007199254740991)]


class NewProposal(Payload):
    reason: NonBlankReason
    terms: Annotated[list[ProposalTerm], Field(min_length=2, max_length=100)]


class Vote(Payload):
    choice: Literal["YES", "NO", "ABSTAIN"]
    consent_to_increase: Annotated[bool, Field(strict=True)] = False


class Acceptance(Payload):
    accepted: Annotated[bool, Field(strict=True)]


class DueDate(Payload):
    due_at: AwareDatetime
    reason: NonBlankReason


class ExtensionDecision(Acceptance):
    reason: NonBlankReason


class ReminderPreference(Payload):
    collection_enabled: Annotated[bool, Field(strict=True)]


def idempotent(cur, actor_id, request_key, route, payload, operation):
    canonical = json.dumps([route, payload.model_dump(mode="json")], sort_keys=True)
    fingerprint = hashlib.sha256(canonical.encode()).hexdigest()
    cur.execute("""
        INSERT INTO idempotency_records (actor_id, request_key, fingerprint)
        VALUES (%s, %s, %s) ON CONFLICT DO NOTHING
        RETURNING request_key
    """, (actor_id, request_key, fingerprint))
    if cur.fetchone() is None:
        cur.execute("""
            SELECT fingerprint, response FROM idempotency_records
            WHERE actor_id = %s AND request_key = %s
        """, (actor_id, request_key))
        prior = cur.fetchone()
        if prior["fingerprint"] != fingerprint:
            raise HTTPException(409, "This idempotency key is already used for another request.")
        return prior["response"]

    result = operation()
    cur.execute("""
        UPDATE idempotency_records SET response = %s WHERE actor_id = %s AND request_key = %s
    """, (Json(result), actor_id, request_key))
    return result


def create_app(settings: Settings | None = None):
    settings = settings or Settings.from_env()
    @asynccontextmanager
    async def lifespan(app):
        stop = asyncio.Event()
        worker = asyncio.create_task(reminders.worker_loop(settings, stop)) if settings.reminder_worker else None
        try:
            yield
        finally:
            stop.set()
            if worker:
                await worker
    app = FastAPI(title="RoomSync", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

    @app.middleware("http")
    async def api_security(request, call_next):
        if request.url.path.startswith("/api/"):
            if request.method not in {"GET", "HEAD", "OPTIONS"}:
                if request.headers.get("origin") != settings.origin:
                    return JSONResponse(
                        {"detail": "Request origin is not allowed."}, status_code=403,
                        headers={"Cache-Control": "no-store"},
                    )
            response = await call_next(request)
            response.headers["Cache-Control"] = "no-store"
            return response
        return await call_next(request)

    @app.post("/api/session", status_code=204)
    def login(payload: Credentials, request: Request, response: Response):
        with connect(settings.database_url) as db, db.cursor() as cur:
            member_id = authenticate(cur, payload.username, payload.password)
            if prior := request.cookies.get(COOKIE):
                cur.execute("DELETE FROM sessions WHERE token_hash = %s", (session_token_hash(prior),))
            cur.execute("DELETE FROM sessions WHERE expires_at <= now()")
            token = secrets.token_urlsafe(32)
            cur.execute("""
                INSERT INTO sessions (token_hash, member_id, expires_at)
                VALUES (%s, %s, now() + %s)
            """, (session_token_hash(token), member_id, SESSION_LIFETIME))
        response.set_cookie(
            COOKIE, token, max_age=int(SESSION_LIFETIME.total_seconds()), httponly=True,
            secure=settings.origin.startswith("https://"), samesite="lax",
        )

    @app.get("/api/session")
    def get_session(request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            return {"viewer": viewer(cur, request)}

    @app.delete("/api/session", status_code=204)
    def logout(request: Request, response: Response):
        if token := request.cookies.get(COOKIE):
            with connect(settings.database_url) as db, db.cursor() as cur:
                cur.execute("DELETE FROM sessions WHERE token_hash = %s", (session_token_hash(token),))
        response.delete_cookie(COOKIE, httponly=True, secure=settings.origin.startswith("https://"))

    @app.get("/api/groups")
    def get_groups(request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            return groups.list_groups(cur, viewer(cur, request)["id"])

    @app.post("/api/groups", status_code=201)
    def add_group(payload: NewGroup, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            return idempotent(cur, actor, key, "create-group", payload,
                              lambda: groups.create_group(cur, actor, payload.name))

    @app.get("/api/groups/{group_id}")
    def get_group(group_id: ResourceId, request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            return groups.group_detail(cur, group_id, viewer(cur, request)["id"])

    @app.post("/api/groups/{group_id}/invitations", status_code=204)
    def add_invitation(group_id: ResourceId, payload: Invitation, request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            groups.invite(cur, group_id, viewer(cur, request)["id"], payload.username)

    @app.post("/api/groups/{group_id}/join", status_code=204)
    def join_group(group_id: ResourceId, request: Request, payload: JoinInvitation | None = None):
        with connect(settings.database_url) as db, db.cursor() as cur:
            groups.join(cur, group_id, viewer(cur, request)["id"],payload.invitation_id if payload else None)

    @app.post("/api/groups/{group_id}/exit")
    def exit_group(group_id: ResourceId, payload: Payload, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            groups.authorize_exit(cur, group_id, actor)
            return idempotent(cur, actor, key, f"exit-group:{group_id}", payload,
                              lambda: groups.exit_group(cur, group_id, actor))

    @app.get("/api/groups/{group_id}/expenses")
    def get_group_expenses(group_id: ResourceId, request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            groups.require_group(cur, group_id, actor)
            return ledger.list_expenses(cur, actor, group_id)

    @app.post("/api/groups/{group_id}/expenses", status_code=201)
    def add_group_expense(group_id: ResourceId, payload: NewGroupExpense, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            groups.require_group(cur, group_id, actor)
            payload.participant_ids.sort()
            return idempotent(
                cur, actor, key, f"create-group-expense:{group_id}", payload,
                lambda: ledger.create_group_expense(
                    cur, group_id, actor, payload.description, payload.total_minor,
                    payload.participant_ids, payload.remainder_policy,
                ),
            )

    @app.get("/api/expenses")
    def get_expenses(request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            return ledger.list_expenses(cur, viewer(cur, request)["id"])

    @app.post("/api/expenses", status_code=201)
    def add_expense(payload: NewExpense, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            return idempotent(cur, actor, key, "create-expense", payload,
                              lambda: ledger.create_expense(cur, actor, payload.description, payload.total_minor))

    @app.get("/api/expenses/{expense_id}")
    def get_expense(expense_id: ResourceId, request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            cur.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            actor = viewer(cur, request)["id"]
            expense = ledger.expense_detail(cur, expense_id, actor, settings.links)
            cur.execute("SELECT 1 FROM group_memberships WHERE group_id=%s AND member_id=%s AND status='active'",(expense["group_id"],actor))
            expense["viewer_active"] = cur.fetchone() is not None
            adjustments.attach_history(cur, expense["shares"])
            proposals.attach_history(cur, expense)
            disputes.attach_threads(cur, expense["shares"])
            reminders.attach_schedules(cur, expense["shares"])
            for share in expense["shares"]:
                share["can_open_dispute"] = actor == share["debtor_id"] and share["outstanding_minor"] > 0 and (expense["group_id"] is None or expense["viewer_active"])
            return expense

    @app.get("/api/expenses/{expense_id}/export")
    def export_expense(expense_id: ResourceId, request: Request):
        result = get_expense(expense_id, request)
        for share in result["shares"]:
            share.pop("payment_url", None)
            share.pop("active_dispute_revision", None)
        return JSONResponse(jsonable_encoder({"format":"roomsync-history-v1","expense":result}),
                            headers={"Content-Disposition":f'attachment; filename="roomsync-expense-{expense_id}.json"'})

    @app.get("/api/history/export")
    def export_history(request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            cur.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            actor = viewer(cur, request)["id"]
            records = []
            for row in ledger.list_expenses(cur,actor):
                expense = ledger.expense_detail(cur,row["id"],actor,settings.links)
                adjustments.attach_history(cur,expense["shares"])
                proposals.attach_history(cur,expense)
                disputes.attach_threads(cur,expense["shares"])
                reminders.attach_schedules(cur,expense["shares"])
                for share in expense["shares"]:
                    share.pop("payment_url",None)
                    share.pop("active_dispute_revision",None)
                records.append(expense)
            return JSONResponse(jsonable_encoder({"format":"roomsync-history-v1","expenses":records}),
                                headers={"Content-Disposition":'attachment; filename="roomsync-history.json"'})

    @app.post("/api/shares/{share_id}/due-date", status_code=201)
    def set_due_date(share_id: ResourceId, payload: DueDate, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor=viewer(cur,request)["id"]
            share=reminders.authorize_share(cur,share_id,actor,recipient=True)
            return idempotent(cur,actor,key,f"due-date:{share_id}",payload,
                              lambda:reminders.set_due(cur,share,actor,payload.due_at,payload.reason))

    @app.post("/api/shares/{share_id}/extensions", status_code=201)
    def request_extension(share_id: ResourceId, payload: DueDate, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor=viewer(cur,request)["id"]
            share=reminders.authorize_share(cur,share_id,actor)
            return idempotent(cur,actor,key,f"extension:{share_id}",payload,
                              lambda:reminders.request_extension(cur,share,actor,payload.due_at,payload.reason))

    @app.post("/api/extensions/{extension_id}/decision")
    def decide_extension(extension_id: ResourceId, payload: ExtensionDecision, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor=viewer(cur,request)["id"]
            reminders.authorize_decision(cur,extension_id,actor)
            return idempotent(cur,actor,key,f"extension-decision:{extension_id}",payload,
                              lambda:reminders.decide_extension(cur,extension_id,actor,payload.accepted,payload.reason))

    @app.get("/api/home")
    def home_summary(request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            cur.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            return presentation.home(cur, viewer(cur, request)["id"])

    @app.get("/api/notifications")
    def notifications(request: Request):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor=viewer(cur,request)["id"]
            return reminders.inbox(cur,actor)

    @app.post("/api/notifications/{notification_id}/read")
    def read_notification(notification_id: ResourceId, payload: Payload, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor=viewer(cur,request)["id"]
            cur.execute("SELECT 1 FROM notifications WHERE id=%s AND member_id=%s",(notification_id,actor))
            if cur.fetchone() is None:
                raise HTTPException(404,"Notification not found.")
            return idempotent(cur,actor,key,f"read-notification:{notification_id}",payload,
                              lambda:reminders.mark_read(cur,notification_id,actor))

    @app.post("/api/reminder-preferences")
    def set_preferences(payload: ReminderPreference, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor=viewer(cur,request)["id"]
            def save():
                cur.execute("""INSERT INTO reminder_preferences VALUES (%s,%s) ON CONFLICT (member_id)
                               DO UPDATE SET collection_enabled=EXCLUDED.collection_enabled""",(actor,payload.collection_enabled))
                return payload.model_dump()
            return idempotent(cur,actor,key,"reminder-preferences",payload,save)

    @app.post("/api/disputes/{dispute_id}/proposals", status_code=201)
    def publish_proposal(dispute_id: ResourceId, payload: NewProposal, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            dispute = disputes.authorize_response(cur, dispute_id, actor)
            cur.execute("SELECT group_id FROM expenses WHERE id=%s", (dispute["expense_id"],))
            proposals.require_member(cur, cur.fetchone()["group_id"], actor)
            if any(t.delta_minor == 0 for t in payload.terms):
                raise HTTPException(422, "Each proposed change must be nonzero.")
            payload.terms.sort(key=lambda t: t.share_id)
            return idempotent(cur, actor, key, f"publish-proposal:{dispute_id}", payload,
                              lambda: proposals.publish(cur, dispute, actor, [t.model_dump() for t in payload.terms], payload.reason))

    @app.post("/api/proposals/{proposal_id}/votes", status_code=201)
    def record_vote(proposal_id: ResourceId, payload: Vote, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            proposals.authorize_action(cur, proposal_id, actor, "vote")
            return idempotent(cur, actor, key, f"proposal-vote:{proposal_id}", payload,
                              lambda: proposals.vote(cur, proposal_id, actor, payload.choice, payload.consent_to_increase))

    @app.post("/api/proposals/{proposal_id}/consents", status_code=201)
    def record_consent(proposal_id: ResourceId, payload: Acceptance, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            proposals.authorize_action(cur, proposal_id, actor, "consent")
            return idempotent(cur, actor, key, f"proposal-consent:{proposal_id}", payload,
                              lambda: proposals.consent(cur, proposal_id, actor, payload.accepted))

    @app.post("/api/proposals/{proposal_id}/acceptance")
    def accept_proposal(proposal_id: ResourceId, payload: Acceptance, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            proposals.authorize_action(cur, proposal_id, actor, "accept")
            return idempotent(cur, actor, key, f"proposal-acceptance:{proposal_id}", payload,
                              lambda: proposals.accept(cur, proposal_id, actor, payload.accepted))

    @app.post("/api/proposals/{proposal_id}/withdraw")
    def withdraw_proposal(proposal_id: ResourceId, payload: Payload, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            proposals.authorize_action(cur, proposal_id, actor, "withdraw")
            return idempotent(cur, actor, key, f"proposal-withdraw:{proposal_id}", payload,
                              lambda: proposals.withdraw(cur, proposal_id, actor))

    @app.post("/api/shares/{share_id}/waivers", status_code=201)
    def waive_share(share_id: ResourceId, payload: NewWaiver, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            share = adjustments.authorize_waiver(cur, share_id, actor)
            return idempotent(cur, actor, key, f"waive:{share_id}", payload,
                              lambda: adjustments.waive(cur, share, actor, payload.amount_minor, payload.reason))

    @app.post("/api/shares/{share_id}/disputes", status_code=201)
    def open_dispute(share_id: ResourceId, payload: NewDispute, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            share = disputes.authorize_creation(cur, share_id, actor)
            return idempotent(cur, actor, key, f"open-dispute:{share_id}", payload,
                              lambda: disputes.create_dispute(cur, share, actor, payload.amount_minor, payload.reason))

    @app.post("/api/disputes/{dispute_id}/responses", status_code=201)
    def respond_to_dispute(dispute_id: ResourceId, payload: DisputeResponse, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            dispute = disputes.authorize_response(cur, dispute_id, actor)
            return idempotent(cur, actor, key, f"dispute-response:{dispute_id}", payload,
                              lambda: disputes.add_response(cur, dispute, actor, payload.body))

    @app.post("/api/disputes/{dispute_id}/resolve")
    def resolve_dispute(dispute_id: ResourceId, payload: DisputeResolution, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            dispute = disputes.authorize_closure(cur, dispute_id, actor)
            return idempotent(cur, actor, key, f"resolve-dispute:{dispute_id}", payload,
                              lambda: disputes.close_dispute(cur, dispute, actor, "RESOLVED", payload.outcome_revision))

    @app.post("/api/disputes/{dispute_id}/withdraw")
    def withdraw_dispute(dispute_id: ResourceId, payload: Payload, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            dispute = disputes.authorize_closure(cur, dispute_id, actor)
            return idempotent(cur, actor, key, f"withdraw-dispute:{dispute_id}", payload,
                              lambda: disputes.close_dispute(cur, dispute, actor, "WITHDRAWN"))

    @app.post("/api/shares/{share_id}/payments", status_code=201)
    def report(share_id: ResourceId, payload: Amount, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            share = ledger.authorize_share(cur, share_id, actor)
            return idempotent(cur, actor, key, f"report:{share_id}", payload,
                              lambda: ledger.report_payment(cur, share, actor, payload.amount_minor))

    @app.post("/api/payments/{payment_id}/confirm")
    def confirm(payment_id: ResourceId, payload: Amount, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            payment = ledger.authorize_payment(cur, payment_id, actor)
            return idempotent(cur, actor, key, f"confirm:{payment_id}", payload,
                              lambda: ledger.decide_payment(cur, payment, actor, amount_minor=payload.amount_minor))

    @app.post("/api/payments/{payment_id}/reject")
    def reject(payment_id: ResourceId, payload: Rejection, request: Request, key: RequestKey):
        with connect(settings.database_url) as db, db.cursor() as cur:
            actor = viewer(cur, request)["id"]
            payment = ledger.authorize_payment(cur, payment_id, actor)
            return idempotent(cur, actor, key, f"reject:{payment_id}", payload,
                              lambda: ledger.decide_payment(cur, payment, actor, reason=payload.reason))

    if (DIST / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/", include_in_schema=False)
    @app.get("/groups", include_in_schema=False)
    @app.get("/inbox", include_in_schema=False)
    @app.get("/history", include_in_schema=False)
    @app.get("/notifications", include_in_schema=False)
    @app.get("/groups/{group_id}", include_in_schema=False)
    def home():
        index = DIST / "index.html"
        if not index.is_file():
            raise HTTPException(503, "Build the frontend before starting RoomSync.")
        return FileResponse(index)

    return app
