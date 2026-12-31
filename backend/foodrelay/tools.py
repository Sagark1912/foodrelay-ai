"""The agent's tools. The AI and the backup rules use exactly the same ones, with the same limits."""
from __future__ import annotations

import re
from typing import Any, Optional

from . import planner, safety
from .messages import english, m
from .models import ACTIVE, AgentRun, Proposal, Step, hhmm
from .planner import need_score, room_left, unplaced
from .rescue import Refused, Rescue, when


def _tool(name: str, description: str, required: list[str], **props: Any) -> dict:
    return {"type": "function", "function": {"name": name, "description": description,
            "parameters": {"type": "object", "properties": props, "required": required}}}


S, I, L = {"type": "string"}, {"type": "integer"}, {"type": "array", "items": {"type": "string"}}
WHY = {"type": "string", "description": "one plain sentence naming the trade-off, shown to people watching, e.g. 'Gokulam has waited longest, and this still leaves 48 minutes.'"}

SPECS = {s["function"]["name"]: s for s in [
    _tool("check_safety_requirements", "Read the safety rules' decision on a donation.", ["donation_id"], donation_id=S),
    _tool("find_recipients", "List shelters for a lot, with room, need score (0-100) and why some are ruled out.", ["lot_id"], lot_id=S),
    _tool("allocate_food", "Compare every feasible way to place a lot's unplaced meals. Returns options to choose from.",
          ["lot_id"], lot_id=S, skip_recipients=L, skip_volunteers=L),
    _tool("calculate_routes", "Road time between two ids (lot, shelter or volunteer).", ["from_id", "to_id"], from_id=S, to_id=S),
    _tool("assign_volunteer", "Commit one option: creates its deliveries and asks everyone to confirm.", ["plan_id", "reason"], plan_id=S, reason=WHY),
    _tool("request_confirmation", "Ask a plan's volunteers and shelters to confirm. assign_volunteer already does this.", ["plan_id"], plan_id=S),
    _tool("request_extra_capacity", "Ask a shelter to take more meals than it offered.", ["recipient_id", "meals", "reason"], recipient_id=S, meals=I, reason=WHY),
    _tool("monitor_delivery", "Current status and arrival time of every delivery.", []),
    _tool("replan_rescue", "Cancel one delivery that will be late, and get new options for its meals.", ["drop_id", "reason"], drop_id=S, reason=WHY),
    _tool("verify_delivery", "Check whether a shelter has confirmed a delivery by QR code.", ["drop_id"], drop_id=S),
    _tool("stop_rescue", "Send food that cannot reach people to waste recovery. Refused while any safe option remains.", ["lot_id", "reason"], lot_id=S, reason=WHY),
]}


class Toolbox:
    def __init__(self, rescue: Rescue, run: AgentRun, by: str = "model"):
        self.r, self.run, self.by = rescue, run, by
        self.data: dict = {}  # details of the current step, for the interface

    async def call(self, name: str, args: dict) -> dict:
        """Run one tool. A refusal is a normal result the agent can read and work around."""
        fn = getattr(self, f"t_{name}", None)
        if "reason" in args:  # shown to people, so no internal names
            args["reason"] = re.sub(r"\s*\(?\b[PLDRQ]\d{2,}\b\)?", "", str(args["reason"])[:200]).replace("_", " ").strip()
        if fn is None or name not in SPECS:
            return self._note(name, args, f"Tried an unknown tool, {name[:40]}", {"error": "unknown tool"}, False)
        if name == "assign_volunteer" and self.by == "model" and args.get("plan_id") in self.r.w.plans:
            args["reason"] = self._true_reason(self.r.w.plans[args["plan_id"]], args.get("reason", ""))
        known = SPECS[name]["function"]["parameters"]
        missing = [k for k in known["required"] if k not in args and k != "reason"]
        if missing:
            return self._note(name, args, f"Called {name} without {', '.join(missing)}", {"error": f"missing {missing}"}, False)
        self.data = {}
        clean = {k: v for k, v in args.items() if k in known["properties"] and k != "reason"}
        try:
            say, result = await fn(**clean)
        except Refused as e:
            return self._note(name, args, f"Rules refused: {e}", {"refused": str(e)}, False)
        except (KeyError, TypeError, ValueError, AttributeError):
            return self._note(name, args, "Used an id that doesn't exist", {"error": "unknown id or bad value"}, False)
        return self._note(name, args, say, result, True)

    def _true_reason(self, plan, reason: str) -> str:
        """People will believe the reason, so it may only name this plan's shelters and this plan's numbers."""
        w = self.r.w
        going = {d.recipient_id for d in plan.drops}
        option = self._option(plan)
        spare = option["spare_min"]
        fine = {spare - 1, spare, spare + 1, plan.placed, plan.unplaced, option["need_score"], len(going), len(plan.drops)}
        fine |= {d.meals for d in plan.drops} | {w.recipients[i].days_since_last for i in going} | {need_score(w.recipients[i]) for i in going}
        fine |= {int(x) for d in plan.drops for x in re.findall(r"\d+", hhmm(d.eta))} | {int(x) for x in re.findall(r"\d+", option["last_arrival"])}
        elsewhere = any(r.id not in going and r.area.split()[0].lower() in reason.lower() for r in w.recipients.values())
        # singling out one shelter says it needs the food most, so it has to be the one that does
        named = {i for i in going if w.recipients[i].area.split()[0].lower() in reason.lower()}
        most = max(need_score(w.recipients[i]) for i in going) if going else 0
        wrong_one = bool(named) and all(need_score(w.recipients[i]) < most for i in named)
        numbers = {int(x) for x in re.findall(r"(?<![\w.])\d+(?![\w.]*\d)", reason)}
        if reason and not elsewhere and not wrong_one and numbers <= fine:
            return reason
        return m("This arrives soonest, with {n} minutes to spare.", n=spare) if plan.priority == "speed" else m("This reaches the shelters in greatest need.")

    def _note(self, name: str, args: dict, say: str, result: dict, ok: bool) -> dict:
        if ok and name == "assign_volunteer":
            for p in self.r.w.proposals.values():
                if p.plan_id == args.get("plan_id"):
                    p.reason = str(args.get("reason", ""))
        self.run.steps.append(Step(tool=name, say=say, ok=ok, args=args, data=self.data if ok else {}, by=self.by))
        self.r.on_change()
        return result

    # ---- reading ---------------------------------------------------------------------------------
    async def t_check_safety_requirements(self, donation_id: str):
        d = self.r.w.donations[donation_id]
        report = safety.check(d, self.r.w.donors[d.donor_id], self.r.w.clock)
        bad = [c.label for c in report.checks if not c.ok]
        ok = d.status == "approved" and report.decision == "ready"
        say = m("Safety checks passed and signed off by {name}.", name=d.signed_by) if ok else m("This food is not cleared for people.")
        return say, {"cleared": ok, "deadline": when(d.deadline) if d.deadline else None, "problems": bad}

    async def t_find_recipients(self, lot_id: str):
        w = self.r.w
        d = w.donations[w.lots[lot_id].donation_id]
        rows, out = [], []
        for r in w.recipients.values():
            why = planner.refuse_recipient(w, r, d)
            (out if why else rows).append(f"{r.id}: {why}" if why else {"id": r.id, "room": room_left(w, r), "need": need_score(r)})
        rows.sort(key=lambda x: -x["need"])
        return m("{n} shelters can take this food, {k} are ruled out.", n=len(rows), k=len(out)), {"can_take": rows, "ruled_out": out}

    async def t_calculate_routes(self, from_id: str, to_id: str):
        w = self.r.w

        def spot(i):
            x = w.lots.get(i) or w.recipients.get(i) or w.volunteers.get(i) or w.donors[i]
            return (x.lat, x.lng), getattr(x, "name", i)
        (a, an), (b, bn) = spot(from_id), spot(to_id)
        leg = await self.r.router.route(a, b)
        return english("{place} to {to}: {n} minutes.", place=an, to=bn, n=f"{leg.minutes:.0f}"), {"minutes": round(leg.minutes), "km": leg.km, "source": leg.source}

    async def t_monitor_delivery(self):
        w = self.r.w
        rows = [{"id": x.id, "to": x.recipient_id, "by": x.volunteer_id, "meals": x.meals, "status": x.status, "due": hhmm(x.eta),
                 "late": x.eta + planner.HANDOVER_MIN > w.donations[x.donation_id].deadline} for x in w.drops.values() if x.status in ACTIVE]
        late = sum(r["late"] for r in rows)
        return m("Checked {n} deliveries, {k} running late.", n=len(rows), k=late), {"deliveries": rows}

    async def t_verify_delivery(self, drop_id: str):
        w = self.r.w
        x = w.drops[drop_id]
        done = x.status == "delivered"
        name = w.recipients[x.recipient_id].name
        return (m("{who} confirmed {n} meals by QR code.", who=name, n=x.received_meals) if done else english("{who} has not confirmed yet, so nothing is counted.", who=name)), \
            {"delivered": done, "received": x.received_meals}

    # ---- acting ----------------------------------------------------------------------------------
    def _option(self, plan) -> dict:
        w = self.r.w
        need = sum(need_score(w.recipients[d.recipient_id]) * d.meals for d in plan.drops) / max(plan.placed, 1)
        last = max(d.eta for d in plan.drops)
        spare = min(d.spare_min for d in plan.drops) + safety.ARRIVAL_BUFFER
        return {"plan_id": plan.id, "aim": plan.priority, "placed": plan.placed, "unplaced": plan.unplaced, "need_score": round(need),
                "last_arrival": hhmm(last), "spare_min": round(spare),
                "deliveries": [f"{d.volunteer_id}->{d.recipient_id} {d.meals} by {hhmm(d.eta)}" for d in plan.drops]}

    def _shown(self, options: list[dict]) -> list[dict]:
        """The same options for the screen, with who goes where so a plan can be drawn on the map."""
        plans = self.r.w.plans
        return [{**{k: v for k, v in o.items() if k != "deliveries"}, "lot_id": plans[o["plan_id"]].lot_id,
                 "moves": [[d.volunteer_id, d.recipient_id, d.meals] for d in plans[o["plan_id"]].drops]} for o in options]

    async def _options(self, lot, skip_recipients=(), skip_volunteers=()) -> tuple[list[dict], list[str], int]:
        w = self.r.w
        found, seen, skipped = [], set(), []
        for priority in planner.PRIORITIES:
            plan = await planner.plan(w, lot, self.r.router, priority, skip_recipients or (), skip_volunteers or ())
            shape = tuple(sorted((d.volunteer_id, d.recipient_id, d.meals) for d in plan.drops))
            skipped = plan.skipped
            if shape and shape not in seen:
                seen.add(shape)
                w.plans[plan.id] = plan
                found.append(self._option(plan))
        for old in list(w.plans)[:-30]:
            del w.plans[old]
        return found, skipped, unplaced(w, lot)

    async def t_allocate_food(self, lot_id: str, skip_recipients: Optional[list] = None, skip_volunteers: Optional[list] = None):
        found, skipped, meals = await self._options(self.r.w.lots[lot_id], skip_recipients, skip_volunteers)
        if not found:
            return m("No safe way to place these {n} meals right now.", n=meals), {"options": [], "unplaced": meals, "ruled_out": skipped[:7]}
        self.data = {"options": self._shown(found)}
        got = found[0]["placed"]
        if found[0]["unplaced"]:
            say = m("Compared {k} plans. The best places {n} of {total} meals.", k=len(found), n=got, total=meals)
        elif len(found) == 1:
            say = m("One plan is best on every measure. It places all {n} meals.", n=meals)
        else:
            say = m("Compared {k} plans that place all {n} meals.", k=len(found), n=meals)
        return say, {"options": found, **({"ruled_out": skipped[:7]} if found[0]["unplaced"] else {})}

    async def t_assign_volunteer(self, plan_id: str):
        w = self.r.w
        plan = w.plans[plan_id]
        if plan.drop_ids:
            raise Refused("That plan is already in use.")
        lot = w.lots[plan.lot_id]
        if w.approval and (lot.place != "donor" or any(x.donation_id == lot.donation_id and x.status == "cancelled" for x in w.drops.values())):
            return self._propose(plan)
        drops = await self.r.assign(plan, self.run)
        plan.drop_ids = [x.id for x in drops]
        self.data = {"plan_id": plan_id, "aim": plan.priority, "drop_ids": plan.drop_ids}
        who = "\n".join(m("{who} takes {n} to {place}", who=w.volunteers[x.volunteer_id].name, n=x.meals, place=w.recipients[x.recipient_id].name) for x in drops)
        for x in drops:
            self.r.ask(x, self.run)
        return who, {"created": plan.drop_ids, "asked_to_confirm": True, "unplaced": plan.unplaced}

    def _propose(self, plan):
        """Something already went wrong, so this changes what people agreed to: a person decides."""
        w = self.r.w
        why = self.r.stale(plan)
        if why:
            raise Refused(why)
        lot = w.lots[plan.lot_id]
        shown = next((s.data["options"] for s in reversed(self.run.steps) if any(o["plan_id"] == plan.id for o in s.data.get("options", []))), None)
        options = [o for o in shown or self._shown([self._option(plan)]) if o["plan_id"] in w.plans]
        lost = [x for x in w.drops.values() if x.status == "cancelled" and not x.replaced and x.donation_id == lot.donation_id]
        lost = [x for x in lost if x.lot_id == lot.id] or lost
        w.proposals = {k: p for k, p in w.proposals.items() if p.lot_id != lot.id}
        p = Proposal(id=w.next("N"), run_id=self.run.id, lot_id=lot.id, at=w.clock, trigger=self.run.trigger, by=self.by, plan_id=plan.id,
                     plans=[w.plans[o["plan_id"]].model_copy(deep=True) for o in options], options=options,
                     before=[{"volunteer_id": x.volunteer_id, "recipient_id": x.recipient_id, "meals": x.meals, "reason": x.cancel_reason} for x in lost])
        w.proposals[p.id] = p
        self.data = {"plan_id": plan.id, "aim": plan.priority}
        return m("Waiting for the coordinator to approve the new plan."), {"waiting_for_approval": True, "note": "do not assign this lot again"}

    async def t_request_confirmation(self, plan_id: str):
        w = self.r.w
        ids = w.plans[plan_id].drop_ids
        if not ids:
            raise Refused("Assign that plan first.")
        for i in ids:
            self.r.ask(w.drops[i], self.run)
        return english("Everyone in this plan has been asked to confirm."), {"asked": True}

    async def t_request_extra_capacity(self, recipient_id: str, meals: int):
        a = self.r.ask_room(recipient_id, int(meals))
        return m("Asked {who} to make room for {n} more.", who=self.r.w.recipients[recipient_id].name, n=a.meals), {"asked": True, "note": "the reply comes later"}

    async def t_replan_rescue(self, drop_id: str):
        w = self.r.w
        x = w.drops[drop_id]
        if x.status not in ACTIVE:
            raise Refused(f"{drop_id} is already {x.status}.")
        late = x.eta + planner.HANDOVER_MIN > w.donations[x.donation_id].deadline
        if x.status in ("to_dropoff", "arrived") and not late:
            raise Refused("That food is on its way and on time.")
        lot = w.lots[x.lot_id]
        skip = [x.recipient_id] if late else []
        self.r.release(x, m("Replanned"))
        found, skipped, meals = await self._options(lot, skip)
        self.data = {"options": self._shown(found)}
        say = m("Took {n} meals off a late delivery and found {k} other plans.", n=meals, k=len(found))
        return say, {"lot_id": lot.id, "options": found, **({} if found else {"ruled_out": skipped[:7]})}

    async def t_stop_rescue(self, lot_id: str):
        w = self.r.w
        lot = w.lots[lot_id]
        if lot.status == "open":
            could = await planner.who_could_stretch(w, lot, self.r.router)
            if could:
                raise Refused(f"Ask {could[0][0].name} ({could[0][0].id}) for extra room first.")
        d = await self.r.dispose(lot_id, lot.hold_reason or m("No shelter could take it in time"))
        return m("{n} meals cannot reach people safely, so they go to {place}.", n=d.meals, place=w.processors[d.processor_id].name), {"meals": d.meals, "sent_to": d.processor_id}


def unplaced_lots(rescue: Rescue) -> list:
    return [l for l in rescue.w.lots.values() if unplaced(rescue.w, l) > 0]
