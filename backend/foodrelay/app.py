"""HTTP API. Every rule lives in rescue.py and safety.py; this file only passes requests through."""
from __future__ import annotations

import asyncio
import os
import secrets
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import date, timedelta
from pathlib import Path
from typing import Literal, Optional

import httpx
from fastapi import Depends, FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from . import ailog, evaluation, extract, insights, planner, store
from .agent import LANGUAGES
from .llm import Brain
from .messages import english, m
from .models import ACTIVE, CARRYING, Donation, hhmm
from .rescue import Refused
from .routing import Router, km
from .session import Session, Sessions

DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
SPEEDS = (1, 10, 30, 60)


class Limiter:
    """Small per-address limits, so one visitor cannot use up the free AI allowance."""
    def __init__(self):
        self.hits: dict[tuple[str, str], deque] = defaultdict(deque)

    def check(self, request: Request, what: str, most: int, seconds: int) -> None:
        who = request.client.host if request.client else "?"
        if os.getenv("RENDER"):  # behind Render's proxy every request seems to come from the proxy itself
            who = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for", who).split(",")[0].strip()
        q, now = self.hits[who, what], time.time()
        while q and q[0] < now - seconds:
            q.popleft()
        if len(q) >= most:
            raise HTTPException(429, m("Too many requests. Wait a minute and try again."))
        q.append(now)
        if len(self.hits) > 5000:
            self.hits.clear()


class ClockIn(BaseModel):
    speed: Optional[int] = None
    paused: Optional[bool] = None


class LanguageIn(BaseModel):
    language: str


class BreakIn(BaseModel):
    kind: Literal["cancel", "breakdown", "shelter", "traffic", "silent", "cold", "probe"]
    drop_id: Optional[str] = None
    lat: Optional[float] = Field(None, ge=12.2, le=12.42)
    lng: Optional[float] = Field(None, ge=76.5, le=76.8)


class ApproveIn(BaseModel):
    plan_id: str = Field("", max_length=20)


class ApprovalIn(BaseModel):
    on: bool


class IntakeIn(BaseModel):
    text: str = Field(max_length=600)
    language: str = "en"
    draft: dict = Field(default_factory=dict)
    asking: str = ""


class DonationIn(BaseModel):
    donor_id: str
    item: str = Field(min_length=2, max_length=60)
    meals: int = Field(ge=1, le=2000)
    veg: Optional[bool] = None
    allergens: Optional[list[str]] = None
    prepared_at: Optional[float] = Field(None, ge=0, lt=1440)
    storage: Optional[Literal["hot", "chilled", "ambient"]] = None
    temp_c: Optional[float] = None
    unserved: Optional[bool] = None
    packed: Optional[bool] = None
    away_from_waste: Optional[bool] = None
    use_by: Optional[float] = Field(None, ge=0, lt=2880)
    replaces: Optional[str] = None


class SignIn(BaseModel):
    name: str = Field(max_length=60)
    approve: bool = True
    deadline: Optional[float] = None


class ReplyIn(BaseModel):
    yes: bool
    meals: Optional[int] = None


class ShelterIn(BaseModel):
    capacity: Optional[int] = Field(None, ge=0, le=2000)
    open: Optional[bool] = None


class ReceiveIn(BaseModel):
    code: str = Field(max_length=300)
    meals: int = Field(ge=0, le=2000)
    temp_c: Optional[float] = None


class SensorIn(BaseModel):
    session: str
    volunteer: str
    temp_c: Optional[float] = None


def create_app(router: Optional[Router] = None, brain: Optional[Brain] = None, storage=None, approval: bool = False) -> FastAPI:
    sessions = Sessions(router or Router(online=os.getenv("OFFLINE", "") != "1"), brain or Brain(log=ailog.from_env()), storage or store.from_env(), approval)
    limiter = Limiter()

    @asynccontextmanager
    async def life(_: FastAPI):
        yield
        for s in sessions.live.values():
            await s.save()

    app = FastAPI(title="FoodRelay AI", lifespan=life)
    app.state.sessions = sessions
    origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"], allow_headers=["content-type"])

    @app.exception_handler(Refused)
    async def refused(_: Request, e: Refused):
        return JSONResponse({"detail": str(e)}, 409)

    async def session(sid: str) -> Session:
        s = await sessions.get(sid)
        if s is None:
            raise HTTPException(404, m("This rescue no longer exists. Start a new one."))
        return s

    def find(table: dict, id: str):
        if id not in table:
            raise HTTPException(404, "Not found.")
        return table[id]

    def done(s: Session) -> dict:
        s.touch()
        s.ensure_loop()
        return {"ok": True}

    # ---- sessions ------------------------------------------------------------------------------------
    @app.get("/api/health")
    async def health():
        return {"ok": True, "ai": sessions.brain.status(), "store": sessions.store.name, "requests": sessions.brain.requests}

    @app.post("/api/sessions")
    async def create(request: Request):
        limiter.check(request, "create", 20, 600)
        s = await sessions.create()
        return {"id": s.w.id}

    @app.get("/api/s/{sid}")
    async def state(s: Session = Depends(session)):
        return s.view()

    @app.get("/api/s/{sid}/live")
    async def live(request: Request, s: Session = Depends(session)):
        import json
        if len(s.viewers) >= 12:
            raise HTTPException(429, english("Too many screens are open for this rescue."))
        q: asyncio.Queue = asyncio.Queue(maxsize=4)
        s.viewers.add(q)
        s.ensure_loop()

        async def stream():
            try:
                yield f"retry: 1500\nevent: state\ndata: {json.dumps(s.view(), separators=(',', ':'), ensure_ascii=False)}\n\n"
                while True:
                    try:
                        yield await asyncio.wait_for(q.get(), 15)
                    except asyncio.TimeoutError:
                        yield ": still here\n\n"
            finally:
                s.viewers.discard(q)
                s.last_used = time.time()
        return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @app.post("/api/s/{sid}/clock")
    async def clock(body: ClockIn, s: Session = Depends(session)):
        if body.speed in SPEEDS:
            s.w.speed = body.speed
        if body.paused is not None:
            s.w.paused = body.paused
        return done(s)

    @app.post("/api/s/{sid}/language")
    async def language(body: LanguageIn, s: Session = Depends(session)):
        """The language the AI writes its reasons in, set by mission control."""
        if body.language in LANGUAGES and s.w.language != body.language:
            s.w.language = body.language
            s.touch()
        return {"ok": True}

    # ---- the coordinator ---------------------------------------------------------------------------------
    @app.post("/api/s/{sid}/proposals/{pid}/approve")
    async def approve(pid: str, body: ApproveIn, s: Session = Depends(session)):
        p = s.w.proposals.get(pid)
        overruled = await s.rescue.approve(pid, body.plan_id)
        # what the AI suggested and what a person chose, without names or places, for the learning dataset
        sessions.brain.log.feedback(overruled, {"suggested": p.plan_id, "chosen": body.plan_id or p.plan_id, "by": p.by, "options": [
            {k: o[k] for k in ("plan_id", "aim", "placed", "unplaced", "need_score", "spare_min")} | {"trips": len(o["moves"])} for o in p.options]})
        return done(s)

    @app.post("/api/s/{sid}/approval")
    async def approval_(body: ApprovalIn, s: Session = Depends(session)):
        """Whether a person approves new plans, or the agent acts on them at once."""
        s.w.approval = body.on
        if not body.on:
            for pid in list(s.w.proposals):
                await s.rescue.approve(pid)
        return done(s)

    # ---- Adaption ----------------------------------------------------------------------------------------
    @app.get("/api/adaption/status")
    async def adaption_status():
        b = sessions.brain
        mine = next((x for x in b.models if x.provider == "adaption"), None)
        return {"configured": mine is not None, "ready": bool(mine and mine.ready(0, time.time())), "model": mine.id if mine else "", "error": mine.last_error if mine else "",
                "stack": b.adaption.stack if b.adaption else "", "dataset": b.adaption.dataset if b.adaption else "",
                "now_deciding": next((x.provider for x in b.models), "rules"), "totals": b.log.summary(), "evaluation": evaluation.saved()}

    @app.get("/api/adaption/activity")
    async def adaption_activity():
        return {"requests": sessions.brain.log.recent()}

    @app.post("/api/adaption/check")
    async def adaption_check(request: Request):
        """A real, tiny request, so anyone can see that the connection works."""
        limiter.check(request, "check", 3, 600)
        b = sessions.brain
        mine = next((x for x in b.models if x.provider == "adaption"), None)
        if mine is None:
            raise HTTPException(503, m("Adaption isn't set up on this server, because it has no API key."))
        tool = {"type": "function", "function": {"name": "ready", "description": "Say that you are ready.", "parameters": {"type": "object", "properties": {"ok": {"type": "boolean"}}, "required": ["ok"]}}}
        ok = await b._ask_adaption(mine, [{"role": "user", "content": "Call ready."}], [tool], {"type": "function", "function": {"name": "ready"}}, 60, "check")
        return {"ok": bool(ok), "model": mine.id, "error": mine.last_error}

    # ---- things going wrong ----------------------------------------------------------------------------
    @app.post("/api/s/{sid}/break")
    async def break_(body: BreakIn, s: Session = Depends(session)):
        w, r = s.w, s.rescue
        if body.kind == "traffic" and body.lat is not None and body.lng is not None:
            r.jam_at(body.lat, body.lng)
            return done(s)
        active = [x for x in w.drops.values() if x.status in ACTIVE]
        before = [x for x in active if x.status not in CARRYING]
        road = [x for x in active if x.status == "to_dropoff"]
        pool = {"cancel": before, "breakdown": road or before, "shelter": road or before, "traffic": road or before,
                "silent": [x for x in active if x.status == "asking" and x.volunteer_reply == "pending"], "cold": road, "probe": road}[body.kind]
        if body.drop_id:
            pool = [x for x in pool if x.id == body.drop_id]
        if not pool:
            raise Refused({"cancel": english("Every volunteer has already collected the food. Try a breakdown."),
                           "silent": english("Nobody is waiting to answer right now. Cancel a volunteer first, then use this."),
                           "cold": english("No food is on the road yet."), "probe": english("No food is on the road yet.")}.get(body.kind, english("There is nothing to break yet. Start the rescue first.")))
        x = max(pool, key=lambda x: (x.meals, x.eta))
        if body.kind == "cancel":
            r.volunteer_cancels(x.volunteer_id)
        elif body.kind == "breakdown":
            r.breakdown(x.volunteer_id)
        elif body.kind == "shelter":
            r.close_shelter(x.recipient_id)
        elif body.kind == "traffic":
            r.jam_road(x.id)
        elif body.kind == "silent":
            w.volunteers[x.volunteer_id].silent = True
            r.log("note", w.volunteers[x.volunteer_id].name, m("Phone is out of reach"))
        elif body.kind == "cold":
            r.temperature(x.lot_id, 54.0)
        else:
            r.temperature(x.lot_id, -127.0)
        return done(s)

    # ---- donor -----------------------------------------------------------------------------------------
    @app.post("/api/s/{sid}/intake")
    async def intake(body: IntakeIn, request: Request, s: Session = Depends(session)):
        limiter.check(request, "intake", 30, 300)
        s.intakes += 1
        draft = extract.clean({**body.draft, "prepared_at": None}, str(body.draft.get("temp_c", "")))
        if isinstance(body.draft.get("prepared_at"), (int, float)):
            draft["prepared_at"] = body.draft["prepared_at"]
        brain = sessions.brain if s.intakes <= 20 else Brain([])
        return await extract.extract(brain, body.text, body.language, draft, body.asking, s.w.clock)

    @app.post("/api/s/{sid}/transcribe")
    async def transcribe(request: Request, audio: UploadFile = File(...), language: str = "en", s: Session = Depends(session)):
        """For browsers without built-in speech recognition."""
        limiter.check(request, "transcribe", 10, 300)
        key = os.getenv("GROQ_API_KEY")
        if not key:
            raise HTTPException(503, m("Speech isn't available right now. Type your message instead."))
        data = await audio.read(6_000_001)
        if len(data) > 6_000_000:
            raise HTTPException(413, m("That recording is too long. Keep it under a minute."))
        try:
            r = await sessions.brain.client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions", headers={"Authorization": f"Bearer {key}"},
                files={"file": ("speech.webm", data, audio.content_type or "audio/webm")},
                data={"model": "whisper-large-v3", "language": language[:2], "temperature": "0"})
            r.raise_for_status()
        except httpx.HTTPError:
            raise HTTPException(503, m("Speech isn't available right now. Type your message instead.")) from None
        return {"text": r.json().get("text", "").strip()}

    @app.post("/api/s/{sid}/donations")
    async def donate(body: DonationIn, s: Session = Depends(session)):
        old = s.w.donations.get(body.replaces or "")
        if old and old.status == "needs_info":  # the donor came back with the missing answers
            del s.w.donations[old.id]
        if len(s.w.donations) >= 8:
            raise Refused(m("This demo holds eight donations. Start a new rescue to add more."))
        data = body.model_dump(exclude={"allergens", "replaces"})
        d = Donation(id=f"FR-{max(int(i.split('-')[1]) for i in ["FR-1000", *s.w.donations]) + 1}",
                     allergens=[a for a in body.allergens or [] if a in extract.ALLERGENS], allergens_known=body.allergens is not None, created_at=s.w.clock, **data)
        s.rescue.add_donation(d)
        done(s)
        return d.model_dump()

    @app.post("/api/s/{sid}/donations/{did}/sign")
    async def sign(did: str, body: SignIn, s: Session = Depends(session)):
        find(s.w.donations, did)
        s.rescue.sign_off(did, body.name, body.approve, body.deadline)
        return done(s)

    # ---- phones ----------------------------------------------------------------------------------------
    @app.post("/api/s/{sid}/{side}/{pid}/here")
    async def here(side: Literal["volunteer", "recipient"], pid: str, s: Session = Depends(session)):
        """A real person has this phone page open, so the demo stops answering for them."""
        person = find(s.w.volunteers if side == "volunteer" else s.w.recipients, pid)
        fresh = person.human_until < time.time()
        person.human_until = time.time() + 25
        if fresh:
            s.touch()
        s.ensure_loop()
        return {"ok": True}

    @app.post("/api/s/{sid}/{side}/{pid}/leave")
    async def leave(side: Literal["volunteer", "recipient"], pid: str, s: Session = Depends(session)):
        find(s.w.volunteers if side == "volunteer" else s.w.recipients, pid).human_until = 0
        return done(s)

    @app.post("/api/s/{sid}/drops/{xid}/reply/{side}")
    async def reply(side: Literal["volunteer", "recipient"], xid: str, body: ReplyIn, s: Session = Depends(session)):
        find(s.w.drops, xid)
        s.rescue.reply(xid, side, body.yes, body.meals)
        return done(s)

    @app.post("/api/s/{sid}/volunteer/{pid}/{what}")
    async def volunteer(pid: str, what: Literal["cancel", "breakdown", "back"], s: Session = Depends(session)):
        v = find(s.w.volunteers, pid)
        if what == "cancel":
            s.rescue.volunteer_cancels(pid)
        elif what == "breakdown":
            s.rescue.breakdown(pid)
        else:
            v.status, v.silent, v.no_more = "available", False, False
            s.rescue.log("note", v.name, m("Available again"))
        return done(s)

    @app.get("/api/s/{sid}/volunteer/{pid}/codes")
    async def codes(pid: str, s: Session = Depends(session)):
        """Only the driver's page gets the handover code; the shelter has to scan or type it."""
        find(s.w.volunteers, pid)
        return {x.id: x.token for x in s.w.drops.values() if x.volunteer_id == pid and x.status in ACTIVE}

    @app.post("/api/s/{sid}/recipient/{pid}/set")
    async def shelter(pid: str, body: ShelterIn, s: Session = Depends(session)):
        r = find(s.w.recipients, pid)
        if body.open is False:
            s.rescue.close_shelter(pid, m("closed for today"))
        elif body.open:
            r.open, r.closed_reason = True, ""
            s.rescue.log("note", r.name, m("Open for food again"))
        if body.capacity is not None and body.capacity != r.capacity:
            s.rescue.set_capacity(pid, body.capacity)
        if any(planner.unplaced(s.w, l) for l in s.w.lots.values()) and r.open:
            s.rescue.trigger(m("{who} updated how much it can take.", who=r.name))
        return done(s)

    @app.post("/api/s/{sid}/asks/{aid}/reply")
    async def ask_reply(aid: str, body: ReplyIn, s: Session = Depends(session)):
        a = find(s.w.asks, aid)
        s.rescue.reply_room(aid, (body.meals if body.meals is not None else a.meals) if body.yes else 0)
        return done(s)

    @app.post("/api/s/{sid}/recipient/{pid}/receive")
    async def receive(pid: str, body: ReceiveIn, s: Session = Depends(session)):
        find(s.w.recipients, pid)
        x = s.rescue.receive(pid, body.code, body.meals, body.temp_c)
        done(s)
        return {"ok": True, "drop_id": x.id, "meals": x.received_meals}

    @app.get("/api/s/{sid}/box/{token}")
    async def box(token: str, s: Session = Depends(session)):
        """Opened by scanning the QR code on a box with any phone camera."""
        x = next((x for x in s.w.drops.values() if secrets.compare_digest(x.token, token.upper()[:12])), None)
        if x is None:
            raise HTTPException(404, "This code doesn't belong to any delivery.")
        return {"drop_id": x.id, "recipient_id": x.recipient_id, "donation_id": x.donation_id, "status": x.status}

    # ---- temperature sensor ------------------------------------------------------------------------------
    @app.post("/api/sensor")
    async def sensor(body: SensorIn, x_device_key: str = Header("")):
        expected = os.getenv("SENSOR_KEY", "")
        if not expected or not secrets.compare_digest(expected, x_device_key):
            raise HTTPException(401, "Wrong device key.")
        s = await session(body.session)
        lot = next((l for l in s.w.lots.values() if l.volunteer_id == body.volunteer and l.place == "vehicle" and l.meals and l.status == "open"), None)
        if lot is None:
            return {"ok": True, "used": False, "note": "That vehicle is not carrying food."}
        s.rescue.temperature(lot.id, body.temp_c, "sensor")
        done(s)
        return {"ok": True, "used": True, "status": lot.status}

    # ---- insights and passport -----------------------------------------------------------------------------
    @app.get("/api/insights")
    async def all_insights():
        return {"forecast": insights.forecast(), "waste": insights.waste()}

    @app.post("/api/s/{sid}/standby/{event_id}")
    async def standby(event_id: str, s: Session = Depends(session)):
        """Line up enough vehicles for the high end of the forecast, nearest first."""
        e = next((e for e in insights.EVENTS if e["id"] == event_id), None)
        if e is None:
            raise HTTPException(404, "Not found.")
        f, donor = insights.predict(e), s.w.donors[e["donor_id"]]
        free = sorted((v for v in s.w.volunteers.values() if v.checklist_ok and v.status == "available" and not v.standby_for),
                      key=lambda v: km((v.lat, v.lng), (donor.lat, donor.lng)))
        chosen, seats = [], 0
        for v in free:
            if seats >= f["high"]:
                break
            chosen.append(v)
            seats += v.capacity
        if seats < f["high"]:
            raise Refused(m("Only {n} meals of vehicle space are free, and up to {total} may be needed.", n=seats, total=f["high"]))
        for v in chosen:
            v.standby_for = event_id
        shelters = sorted((r for r in s.w.recipients.values() if r.open), key=lambda r: -planner.need_score(r))
        first, room = [], 0
        for r in shelters:
            if room >= f["high"]:
                break
            first.append(r.name)
            room += r.capacity
        s.rescue.log("standby", "Forecast", m("{who} on standby. {low} to {high} meals expected", who=", ".join(v.name for v in chosen), low=f["low"], high=f["high"]))
        done(s)
        return {"volunteers": [v.name for v in chosen], "shelters": first, "space": seats}

    @app.get("/api/s/{sid}/passport/{did}")
    async def passport(did: str, s: Session = Depends(session)):
        w = s.w
        d = find(w.donations, did)
        donor = w.donors[d.donor_id]
        drops = [x for x in w.drops.values() if x.donation_id == did]
        gave = [x for x in drops if x.status == "delivered"]
        names = [w.recipients[x.recipient_id] for x in gave]
        temp = d.temp_c

        def day(minutes: float) -> str:
            """A limit after midnight belongs to the next date."""
            return (date.fromisoformat(w.date) + timedelta(days=int(minutes // 1440))).isoformat()
        both = lambda rows: ", ".join(dict.fromkeys(rows)) or "Not distributed yet"  # noqa: E731
        return {
            "donation": d.model_dump(), "donor": donor.model_dump(), "date": w.date,
            "label": [["Food", d.item], ["Source", f"{donor.name}, {donor.area}"],
                      ["Prepared", f"{w.date}, {hhmm(d.prepared_at)}" if d.prepared_at is not None else "Not stated"],
                      ["Eat before", f"{day(d.deadline)}, {hhmm(d.deadline)}" if d.deadline else "Not set"],
                      ["Type", {True: "Vegetarian", False: "Non-vegetarian", None: "Not stated"}[d.veg]],
                      ["Contains", (", ".join(d.allergens).capitalize() or "No declared allergens") if d.allergens_known else "Not stated"]],
            "record": [["Food donor, name and address", f"{donor.name}, {donor.area}, Mysuru"],
                       ["Distribution organisation, name and address", both(f"{r.name}, {r.area}, Mysuru" for r in names)],
                       ["Donation date", w.date], ["Food item", d.item], ["Batch number", d.batch], ["Date of manufacture", w.date],
                       ["Best before or expiry", f"{day(d.deadline)}, {hhmm(d.deadline)}" if d.deadline else "Not set"], ["Quantity donated", f"{d.meals} meals"],
                       ["Temperature of food", f"{temp:g} °C at donation" if temp is not None else "Not recorded"],
                       ["Quantity distributed", f"{sum(x.received_meals or 0 for x in gave)} meals"],
                       ["Area of distribution", both(r.area for r in names)], ["Date of distribution", w.date if gave else "Not distributed yet"]],
            "journey": [{"meals": x.meals, "to": w.recipients[x.recipient_id].name, "by": w.volunteers[x.volunteer_id].name, "status": x.status,
                         "reason": x.cancel_reason, "picked_up_at": x.picked_up_at, "delivered_at": x.delivered_at, "received": x.received_meals,
                         "temp": x.received_temp} for x in drops],
            "readings": [r.model_dump() for r in w.readings if r.donation_id == did][-200:],
            "disposals": [{**x.model_dump(), "to": w.processors[x.processor_id].name} for x in w.disposals if x.donation_id == did]}

    # ---- website (when the built front end sits next to the API) ---------------------------------------------
    if DIST.exists():
        @app.get("/{path:path}")
        async def site(path: str):
            if path.startswith("api/"):
                raise HTTPException(404, "Not found.")
            target = (DIST / path).resolve()
            if path and target.is_file() and target.is_relative_to(DIST):
                return FileResponse(target)
            return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
    return app


app = create_app(approval=os.getenv("APPROVE_REPLANS", "1") != "0")
