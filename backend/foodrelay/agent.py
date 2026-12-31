"""The orchestrator: something happens, the agent looks, plans, acts and checks its own work.

The AI decides which plan to use, whom to ask and when to stop. Afterwards the backup rules check for
anything left undone, so a slow, rate-limited or confused model can never strand food.
"""
from __future__ import annotations

import json
import logging
import re
import time

from . import planner
from .llm import Brain, NoModel
from .messages import m
from .models import ACTIVE, AgentRun, hhmm
from .planner import need_score, room_left, unplaced
from .rescue import Rescue, when
from .tools import SPECS, Toolbox, unplaced_lots

log = logging.getLogger("foodrelay.agent")
MAX_TURNS = 5
MAX_MODEL_RUNS = 25  # per visitor, so one person cannot use up the day's free requests

SYSTEM = """You are FoodRelay's dispatcher in Mysuru. You rescue surplus cooked food before its time limit.
Rules in the tools decide safety, room, diet and deadlines. They cannot be argued with. If a tool refuses, find another way.
Your judgement is for: which plan to use, whom to ask, and when to stop.
How to work, in as few replies as possible:
1. Meals need a home: call allocate_food and compare the options. Finish one lot before starting the next, because they share the same shelters and drivers. need_score is 0-100 for how badly those shelters have been missed, not a number of meals. Prefer higher need_score when the options leave similar spare_min. Prefer more spare_min when time is short or food is stranded.
2. Call assign_volunteer with the option you chose. It also asks everyone to confirm. In the reason, name a shelter or driver and the actual minutes. Never quote the need score; say who has waited longer instead.
3. Meals still unplaced: call request_extra_capacity for the best shelter. A lot held by safety rules: call stop_rescue. A LATE delivery: call replan_rescue, then assign_volunteer.
4. Nothing more to do: reply without tools, in one or two plain sentences under 35 words. No ids, no markdown."""

LANGUAGES = {"en": "English", "hi": "Hindi", "kn": "Kannada", "ta": "Tamil", "te": "Telugu", "ml": "Malayalam", "mr": "Marathi", "bn": "Bengali"}

CORE = ["allocate_food", "assign_volunteer", "request_extra_capacity", "replan_rescue", "stop_rescue"]


def snapshot(rescue: Rescue, triggers: list[str]) -> str:
    w = rescue.w
    lines = [f"Time {hhmm(w.clock)}.", "What just happened:"] + [f"- {t}" for t in triggers]
    for d in w.donations.values():
        if d.status == "approved":
            lines.append(f"Food {d.id}: {d.item}, {'veg' if d.veg else 'non-veg'}, allergens {', '.join(d.allergens) or 'none'}, hand over by {when(d.deadline)}.")
    for l in w.lots.values():
        if l.status == "held" and l.meals:
            lines.append(f"Lot {l.id}: {l.meals} meals HELD by safety rules ({l.hold_reason}).")
        elif unplaced(w, l):
            where = {"donor": "at the donor", "vehicle": f"in {l.volunteer_id}'s moving vehicle", "roadside": "stranded at the roadside"}[l.place]
            lines.append(f"Lot {l.id}: {unplaced(w, l)} meals need a home, {where}.")
    active = [x for x in w.drops.values() if x.status in ACTIVE]
    if active:
        lines.append("Deliveries: " + "; ".join(f"{x.id} {x.volunteer_id}->{x.recipient_id} {x.meals} {x.status} due {hhmm(x.eta)}{' LATE' if x.risk_flagged else ''}" for x in active))
    lines.append("Shelters: " + "; ".join(
        f"{r.id} room {room_left(w, r)} need score {need_score(r)}/100, last fed {r.days_since_last} days ago" if r.open else f"{r.id} closed" for r in w.recipients.values()))
    waiting = [a.recipient_id for a in w.asks.values() if a.reply == "pending"]
    if w.asks:
        lines.append(f"Already asked for extra room: {', '.join(a.recipient_id for a in w.asks.values())}. Waiting for: {', '.join(waiting) or 'nobody'}.")
    return "\n".join(lines)


def plain(text: str) -> str:
    """The model's closing words, unless they leak internal ids that mean nothing to people."""
    text = re.sub(r"[*_`#]", "", text).strip()
    return "" if re.search(r"\b[PLDRQ]\d{2,}\b", text) else text[:300]


class Agent:
    def __init__(self, rescue: Rescue, brain: Brain):
        self.rescue, self.brain = rescue, brain

    async def handle(self, triggers: list[str]) -> AgentRun:
        w = self.rescue.w
        run = AgentRun(id=w.next("R"), at=w.clock, trigger="\n".join(triggers))
        w.runs.append(run)
        del w.runs[:-40]
        self.rescue.check_proposals()
        self.rescue.on_change()
        began = time.time()
        text = ""
        if await self._settled():
            run.by, run.status = "rules", "done"
            run.summary = m("Nothing needs to change.") + "\n" + self._summary()
            self.rescue.on_change()
            return run
        if self.brain.models and w.model_runs < MAX_MODEL_RUNS:
            w.model_runs += 1
            try:
                text = await self._think(run, triggers)
            except NoModel as e:
                run.note = m("The AI service is busy or offline. Backup rules took over.")
                log.info("model unavailable: %s", e)
        else:
            run.note = m("The AI service is busy or offline. Backup rules took over.")
        by_model = bool(run.steps) or bool(text)
        before = len(run.steps)
        await self._finish(run)
        by_rules = len(run.steps) > before
        run.by = "both" if by_model and by_rules else "model" if by_model else "rules"
        run.summary = text if text and not by_rules else self._summary()
        run.status, run.seconds = "done", round(time.time() - began, 1)
        self.rescue.on_change()
        return run

    async def _think(self, run: AgentRun, triggers: list[str]) -> str:
        box = Toolbox(self.rescue, run)
        fresh = any(t.startswith("New donation") for t in triggers)
        specs = [SPECS[n] for n in (["check_safety_requirements"] if fresh else []) + CORE]
        spoken = LANGUAGES.get(self.rescue.w.language, "English")
        rules = SYSTEM if spoken == "English" else f"{SYSTEM}\nWrite every reason and your closing words in simple, everyday {spoken}, in its own script. Keep ids and tool names in English."
        messages = [{"role": "system", "content": rules}, {"role": "user", "content": snapshot(self.rescue, triggers)}]
        for _ in range(MAX_TURNS):
            reply, model = await self.brain.chat(messages, specs, purpose="plan" if fresh else "replan")
            run.model, run.requests = model, run.requests + 1
            run.provider = self.brain.provider(model) if hasattr(self.brain, "provider") else ""
            messages.append(reply)
            calls = reply.get("tool_calls") or []
            if not calls:
                return plain(reply["content"])
            for c in calls[:6]:
                try:
                    args = json.loads(c["function"]["arguments"])
                    args = args if isinstance(args, dict) else {}
                except ValueError:
                    args = {}
                result = await box.call(c["function"]["name"], args)
                messages.append({"role": "tool", "tool_call_id": c["id"], "content": json.dumps(result, separators=(",", ":"))})
            for c in calls[6:]:
                messages.append({"role": "tool", "tool_call_id": c["id"], "content": '{"error":"too many calls at once"}'})
            if await self._settled():
                return ""  # everything has a home, so another request would only spend the free allowance
        return ""

    async def _settled(self) -> bool:
        """True when nothing more can be done until somebody answers."""
        w = self.rescue.w
        held = any(l.status == "held" and l.meals for l in w.lots.values())
        late = any(x.risk_flagged and x.status in ACTIVE for x in w.drops.values())
        if held or late:
            return False
        waiting = {p.lot_id for p in w.proposals.values()}
        lots = [l for l in unplaced_lots(self.rescue) if l.id not in waiting]
        for lot in lots:
            if await self.rescue.has_plan(lot):
                return False
        return not lots or any(a.reply == "pending" for a in w.asks.values())

    async def _finish(self, run: AgentRun) -> None:
        """Backup rules: do whatever is still undone, with the same tools and the same limits."""
        r, w = self.rescue, self.rescue.w
        box = Toolbox(r, run, by="rules")
        for x in list(w.drops.values()):
            if x.status in ACTIVE and x.status != "arrived" and x.eta + planner.HANDOVER_MIN > w.donations[x.donation_id].deadline:
                await box.call("replan_rescue", {"drop_id": x.id, "reason": ""})
            elif x.status == "asking" and not x.asked:
                r.ask(x)  # assigned by the AI but never sent
        for lot in list(w.lots.values()):
            if lot.status == "held" and lot.meals:
                await box.call("stop_rescue", {"lot_id": lot.id})
        for lot in unplaced_lots(r):
            if any(p.lot_id == lot.id for p in w.proposals.values()):
                continue  # a person has this one
            rushed = lot.place != "donor" or any(x.lot_id == lot.id for x in w.drops.values())
            options = (await box.call("allocate_food", {"lot_id": lot.id})).get("options", [])
            if options:
                best = max(options, key=lambda o: (o["placed"], o["spare_min"] if rushed or o["spare_min"] < 20 else o["need_score"]))
                await box.call("assign_volunteer", {"plan_id": best["plan_id"], "reason":
                               m("This arrives soonest, with {n} minutes to spare.", n=best["spare_min"]) if rushed else m("This reaches the shelters in greatest need.")})
            left = 0 if any(p.lot_id == lot.id for p in w.proposals.values()) else unplaced(w, lot)
            if left and not any(a.reply == "pending" for a in w.asks.values()):
                could = await planner.who_could_stretch(w, lot, r.router)
                if could:
                    await box.call("request_extra_capacity", {"recipient_id": could[0][0].id, "meals": min(left, could[0][1])})
                else:
                    await box.call("stop_rescue", {"lot_id": lot.id})

    def _summary(self) -> str:
        w = self.rescue.w
        active = [x for x in w.drops.values() if x.status in ACTIVE]
        held = {p.lot_id for p in w.proposals.values()}
        left = sum(unplaced(w, l) for l in w.lots.values() if l.id not in held)
        parts = [m("Waiting for the coordinator to approve the new plan.")] if held else []
        if active:
            n = len({x.recipient_id for x in active})
            parts.append(m("{n} meals are assigned to {k} shelters, the last due {time}.", n=sum(x.meals for x in active), k=n, time=when(max(x.eta for x in active))))
        if left:
            parts.append(m("{n} meals still need a home; waiting for a reply.", n=left))
        return "\n".join(parts) or m("Nothing else is waiting.")
