"""One visitor's rescue: its own clock, its own agent, and live updates to every open screen."""
from __future__ import annotations

import asyncio
import json
import logging
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Optional

from . import planner, seed
from .agent import Agent
from .llm import Brain
from .messages import english, m
from .models import ACTIVE, World
from .planner import need_score, room_left, unplaced
from .rescue import Rescue
from .routing import Router

log = logging.getLogger("foodrelay.session")
TICK = .25           # real seconds between steps
THINKING_SPEED = 3   # the demo clock slows down while the agent works
HUMAN_SPEED = 1.5    # and nearly stops while a real person has a question to answer
IST = timezone(timedelta(hours=5, minutes=30))


class Session:
    def __init__(self, world: World, router: Router, brain: Brain, store):
        self.w, self.store = world, store
        self.rescue = Rescue(world, router, self.touch)
        self.agent = Agent(self.rescue, brain)
        self.version = 1
        self.saved = 0
        self.viewers: set[asyncio.Queue] = set()
        self.thinking = False
        self.last_used = time.time()
        self.intakes = 0
        self.task: Optional[asyncio.Task] = None
        self.agent_task: Optional[asyncio.Task] = None

    def touch(self) -> None:
        self.version += 1

    # ---- clock -----------------------------------------------------------------------------------
    def human_waiting(self) -> bool:
        w, now = self.w, time.time()
        for x in w.drops.values():
            v, r = w.volunteers[x.volunteer_id], w.recipients[x.recipient_id]
            if x.status == "asking" and x.asked and (
                    (x.volunteer_reply == "pending" and now < v.human_until) or (x.recipient_reply == "pending" and now < r.human_until)):
                return True
            if x.status == "arrived" and now < r.human_until:
                return True
        if w.proposals:  # the coordinator has a plan to approve
            return True
        return any(a.reply == "pending" and now < w.recipients[a.recipient_id].human_until for a in w.asks.values())

    def speed(self) -> float:
        s = self.w.speed
        if self.thinking or self.w.triggers:
            s = min(s, THINKING_SPEED)
        return min(s, HUMAN_SPEED) if self.human_waiting() else s

    def busy(self) -> bool:
        w = self.w
        return any(x.status in ACTIVE for x in w.drops.values()) or any(l.status == "open" and l.meals for l in w.lots.values()) or any(
            a.reply == "pending" for a in w.asks.values())

    def advance(self, real: float) -> None:
        if self.w.paused or not self.busy():
            return
        left = real * self.speed() / 60
        while left > 0:
            dt = min(left, .25)
            self.rescue.step(dt)
            left -= dt

    async def loop(self) -> None:
        last, sent, beat = time.monotonic(), 0, 0
        try:
            while self.viewers or self.thinking:
                await asyncio.sleep(TICK)
                now = time.monotonic()
                self.advance(min(now - last, 1))
                last = now
                self.wake_agent()
                beat += 1
                if self.version != sent:
                    sent = self.version
                    self.send("state", self.view())
                elif beat % 2 == 0:
                    self.send("tick", self.tick())
                if beat % 24 == 0:
                    await self.save()
        except Exception:
            log.exception("session loop stopped")
        finally:
            self.task = None
            await self.save()

    def ensure_loop(self) -> None:
        if self.task is None or self.task.done():
            self.task = asyncio.create_task(self.loop())

    def wake_agent(self) -> None:
        if self.w.triggers and not self.thinking and not self.w.paused:
            triggers, self.w.triggers = self.w.triggers, []
            self.thinking = True
            self.agent_task = asyncio.create_task(self._work(triggers))

    async def _work(self, triggers: list[str]) -> None:
        try:
            await self.agent.handle(triggers)
        except Exception:
            log.exception("agent run failed")
            for run in self.w.runs:
                if run.status == "running":
                    run.status, run.summary = "done", english("This step hit an error. The next one will retry it.")
        finally:
            self.thinking = False
            self.touch()

    async def save(self) -> None:
        if self.saved == self.version:
            return
        version = self.version
        try:
            await self.store.save(self.w.id, self.w.model_dump_json())
            self.saved = version
        except Exception as e:
            log.warning("could not save session: %s", type(e).__name__)

    # ---- live updates ----------------------------------------------------------------------------
    def send(self, kind: str, data: dict) -> None:
        text = f"event: {kind}\ndata: {json.dumps(data, separators=(',', ':'), ensure_ascii=False)}\n\n"
        for q in self.viewers:
            if q.full():
                q.get_nowait()  # a slow phone skips to the newest update
                if kind == "tick":
                    text = f"event: state\ndata: {json.dumps(self.view(), separators=(',', ':'), ensure_ascii=False)}\n\n"
            q.put_nowait(text)

    def tick(self) -> dict:
        w = self.w
        return {"clock": round(w.clock, 2), "speed_now": self.speed(), "thinking": self.thinking,
                "at": {v.id: [round(v.lat, 5), round(v.lng, 5)] for v in w.volunteers.values()},
                "eta": {x.id: round(x.eta, 1) for x in w.drops.values() if x.status in ACTIVE},
                "temp": {l.id: round(l.temp_c, 1) for l in w.lots.values() if l.temp_c is not None and l.meals}}

    def view(self) -> dict:
        """What the screens may see. QR codes and hidden settings stay on the server."""
        w, now = self.w, time.time()
        recipients = []
        for r in w.recipients.values():
            d = r.model_dump(exclude={"stretch", "human_until"})
            recipients.append({**d, "room": room_left(w, r), "need": need_score(r), "human": now < r.human_until})
        volunteers = [{**v.model_dump(exclude={"human_until", "silent", "no_more"}), "human": now < v.human_until,
                       "busy": bool(planner.current_drops(w, v.id))} for v in w.volunteers.values()]
        drops = []
        for x in w.drops.values():
            live = x.status in ACTIVE
            drops.append(x.model_dump(exclude={"token"} if live else {"token", "pickup_route", "drop_route"}))
        delivered = sum(x.received_meals or 0 for x in w.drops.values() if x.status == "delivered")
        return {
            "id": w.id, "date": w.date, "clock": w.clock, "speed": w.speed, "speed_now": self.speed(), "paused": w.paused,
            "started": w.started, "language": w.language, "thinking": self.thinking, "ai": self.agent.brain.available,
            "donors": [d.model_dump() for d in w.donors.values()], "recipients": recipients, "volunteers": volunteers,
            "processors": [p.model_dump() for p in w.processors.values()], "donations": [d.model_dump() for d in w.donations.values()],
            "lots": [{**l.model_dump(), "unplaced": unplaced(w, l)} for l in w.lots.values() if l.meals],
            "drops": drops, "asks": [a.model_dump() for a in w.asks.values()], "disposals": [d.model_dump() for d in w.disposals],
            "approval": w.approval, "proposals": [p.model_dump(exclude={"plans"}) for p in w.proposals.values()],
            "jam": w.jam.model_dump() if w.jam else None, "events": [e.model_dump() for e in w.events[-80:]],
            "runs": [r.model_dump() for r in w.runs[-15:]],
            "totals": {"delivered": delivered, "offered": sum(d.meals for d in w.donations.values()),
                       "disposed": sum(d.meals for d in w.disposals), "trouble": w.trouble}}


class Sessions:
    LIMIT = 400

    def __init__(self, router: Router, brain: Brain, store, approval: bool = False):
        self.approval = approval
        self.router, self.brain, self.store = router, brain, store
        self.live: dict[str, Session] = {}

    async def create(self) -> Session:
        await self.trim()
        world = seed.new_world(secrets.token_urlsafe(9), datetime.now(IST).date().isoformat())
        world.approval = self.approval
        s = Session(world, self.router, self.brain, self.store)
        s.rescue.add_donation(seed.wedding())
        self.live[world.id] = s
        await s.save()
        return s

    async def get(self, id: str) -> Optional[Session]:
        s = self.live.get(id)
        if s is None:
            text = await self.store.load(id)
            if text is None:
                return None
            if id in self.live:  # another request loaded it while this one waited
                return self.live[id]
            world = World.model_validate_json(text)
            for run in world.runs:
                if run.status == "running":  # the server restarted in the middle of a decision
                    run.status, run.summary = "done", english("Interrupted by a restart.")
                    world.triggers.append(m("The service restarted. Check every delivery and every unplaced meal."))
            s = self.live[id] = Session(world, self.router, self.brain, self.store)
        s.last_used = time.time()
        return s

    async def trim(self) -> None:
        idle = sorted((s for s in self.live.values() if not s.viewers and not s.thinking), key=lambda s: s.last_used)
        for s in idle:
            if time.time() - s.last_used > 3600 or len(self.live) >= self.LIMIT:
                await s.save()
                self.live.pop(s.w.id, None)


__all__ = ["Session", "Sessions"]
