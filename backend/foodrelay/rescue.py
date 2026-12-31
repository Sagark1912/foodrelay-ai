"""What can happen in a rescue: people reply, vehicles move, things break. No AI in this file.

Every method keeps two promises: meals are never invented or lost, and nothing unsafe or late is
ever marked as delivered.
"""
from __future__ import annotations

import secrets
import time
from typing import Optional

from . import planner, safety
from .messages import english, m
from .models import (ACTIVE, CARRYING, AgentRun, Ask, Disposal, Donation, Drop, Event, Jam, Lot, Plan, Reading, Volunteer, World, hhmm)
from .planner import HANDOVER_MIN, LOAD_MIN, room_left, unplaced
from .routing import Router, at_fraction, km, minutes_left, slowdown

REPLY_LIMIT = 5      # minutes to wait for an answer before the agent looks for someone else
SCAN_MIN = 2         # how long a simulated shelter takes to scan the box
MAX_EVENTS = 300
COOLING = 0.035      # degrees a minute lost in an insulated box


def when(minutes: float) -> str:
    """A clock time, saying so when it falls after midnight."""
    return m("{time} tomorrow", time=hhmm(minutes)) if minutes >= 1440 else hhmm(minutes)


class Refused(Exception):
    """An action that a hard rule does not allow. The message is written for people."""


class Rescue:
    def __init__(self, world: World, router: Router, on_change=lambda: None):
        self.w = world
        self.router = router
        self.on_change = on_change

    # ---- log -----------------------------------------------------------------------------------
    def log(self, kind: str, who: str, text: str, run: Optional[AgentRun] = None) -> None:
        w = self.w
        if kind in ("trouble", "blocked"):
            w.trouble += 1
        w.events.append(Event(id=w.next_event(), at=w.clock, kind=kind, who=who, text=text, run_id=run.id if run else None))
        del w.events[:-MAX_EVENTS]
        self.on_change()

    def trigger(self, text: str) -> None:
        if text not in self.w.triggers:
            self.w.triggers.append(text)
        self.on_change()

    # ---- donation ------------------------------------------------------------------------------
    def add_donation(self, d: Donation) -> Donation:
        w = self.w
        if d.donor_id not in w.donors:
            raise Refused(english("Choose which donor this food is from."))
        d.batch = d.batch or f"B{w.next('')}"
        w.donations[d.id] = d
        self.review(d)
        self.log("donation", w.donors[d.donor_id].name, m("Offered {n} meals of {item}", n=d.meals, item=d.item))
        if d.status == "blocked":
            self._blocked(d)
        return d

    def review(self, d: Donation) -> None:
        d.report = safety.check(d, self.w.donors[d.donor_id], self.w.clock)
        d.status = {"ready": "awaiting_signoff", "needs_info": "needs_info", "blocked": "blocked"}[d.report.decision]
        d.deadline = d.report.deadline

    def _blocked(self, d: Donation) -> None:
        why = "; ".join(c.detail for c in d.report.checks if c.ok is False)
        self.log("blocked", "Safety rules", m("{id} cannot go to people. {why}", id=d.id, why=why))
        lot = self._new_lot(d, d.meals)
        self.hold(lot, why)

    def _new_lot(self, d: Donation, meals: int) -> Lot:
        donor = self.w.donors[d.donor_id]
        lot = Lot(id=self.w.next("L"), donation_id=d.id, meals=meals, place="donor", lat=donor.lat, lng=donor.lng, temp_c=d.temp_c)
        self.w.lots[lot.id] = lot
        return lot

    def sign_off(self, donation_id: str, name: str, approve: bool, deadline: Optional[float] = None) -> Donation:
        d = self.w.donations[donation_id]
        if d.status != "awaiting_signoff":
            raise Refused(english("This donation is not waiting for a sign-off."))
        self.review(d)
        if d.status == "blocked":
            self._blocked(d)
            return d
        if not name.strip():
            raise Refused(m("Enter the name of the person signing off."))
        d.signed_by, d.signed_at = name.strip()[:60], self.w.clock
        self.w.started = True
        if not approve:
            d.status = "blocked"
            self.log("blocked", d.signed_by, m("Rejected {id}", id=d.id))
            self.hold(self._new_lot(d, d.meals), m("Rejected by {name}", name=d.signed_by))
            return d
        if deadline is not None:
            d.deadline = min(d.deadline, deadline)  # a supervisor may shorten the limit, never extend it
        d.status = "approved"
        self._new_lot(d, d.meals)
        self.log("safety", d.signed_by, m("Signed off {id}. Hand over by {time}", id=d.id, time=when(d.deadline)))
        self.trigger(m("New donation {id} approved: {n} meals of {item} at {place}.", id=d.id, n=d.meals, item=d.item, place=self.w.donors[d.donor_id].name))
        return d

    # ---- assignments ---------------------------------------------------------------------------
    async def assign(self, plan: Plan, run: Optional[AgentRun] = None) -> list[Drop]:
        """Turn a plan into drops, checking every limit again against the world as it is now."""
        w = self.w
        lot = w.lots[plan.lot_id]
        if not plan.drops:
            raise Refused(english("That plan places no meals."))
        routes = {}
        for p in plan.drops:  # fetch roads first, so the checks below run without a pause
            v, r = w.volunteers[p.volunteer_id], w.recipients[p.recipient_id]
            end = (r.lat, r.lng)
            if lot.place == "vehicle":
                i = plan.drops.index(p)
                before = plan.drops[i - 1].recipient_id if i else w.drops[p.after].recipient_id if p.after in w.drops else None
                q = w.recipients[before] if before else v
                routes[id(p)] = (None, await self.router.route((q.lat, q.lng), end))
            else:
                start = (v.lat, v.lng)
                if p.after and p.after in w.drops:
                    q = w.recipients[w.drops[p.after].recipient_id]
                    start = (q.lat, q.lng)
                routes[id(p)] = (await self.router.route(start, (lot.lat, lot.lng)), await self.router.route((lot.lat, lot.lng), end))
        d = w.donations[lot.donation_id]
        if d.status != "approved" or lot.status != "open":
            raise Refused(english("This food is on hold, so it cannot be assigned."))
        if plan.placed > unplaced(w, lot):
            raise Refused(english("That plan is out of date. Ask for a new one."))
        made: list[Drop] = []
        run_id = run.id if run else ""
        first = all(x.run_id == run_id for x in w.drops.values() if x.donation_id == d.id)
        try:
            for p in plan.drops:
                v, r = w.volunteers[p.volunteer_id], w.recipients[p.recipient_id]
                why = planner.refuse_recipient(w, r, d)
                if not why and p.meals > room_left(w, r):
                    why = english("only has room for {n}", n=room_left(w, r))
                if why:
                    raise Refused(english("{who}: {why}.", who=r.name, why=why))
                carrying = lot.place == "vehicle"
                if not carrying and (why := planner.refuse_volunteer(w, v, d)):
                    raise Refused(english("{who}: {why}.", who=v.name, why=why))
                if not carrying and p.meals > v.capacity:
                    raise Refused(english("{who} can carry {n} meals at most.", who=v.name, n=v.capacity))
                pickup, drop = routes[id(p)]
                x = Drop(id=w.next("D"), donation_id=d.id, lot_id=lot.id, recipient_id=r.id, volunteer_id=v.id, meals=p.meals,
                         in_vehicle=carrying, first_plan=first, run_id=run_id, pickup_route=pickup, drop_route=drop, token=secrets.token_hex(3).upper(),
                         after=(made[-1].id if carrying and made else p.after))
                w.drops[x.id] = x
                made.append(x)
                if carrying:
                    x.volunteer_reply = "yes"  # the driver already has the food and is being redirected
                self.refresh_eta(x)
                if x.eta + HANDOVER_MIN > d.deadline:
                    raise Refused(english("{who} would be reached at {time}, too late for the {limit} limit.", who=r.name, time=when(x.eta), limit=when(d.deadline)))
        except Refused:
            for x in made:
                del w.drops[x.id]
            raise
        if lot.place == "vehicle":  # a later trip now has to wait for these extra stops too
            v, last = w.volunteers[lot.volunteer_id], made[-1]
            for y in planner.current_drops(w, v.id):
                if not planner.on_board(y):
                    r, food = w.recipients[last.recipient_id], w.lots[y.lot_id]
                    y.after, y.pickup_route = last.id, self.router.quick((r.lat, r.lng), (food.lat, food.lng))
        self.on_change()
        return made

    def stale(self, plan: Plan) -> str:
        """Why a plan can no longer be used, or nothing if it still can."""
        w, lot = self.w, self.w.lots.get(plan.lot_id)
        d = w.donations.get(lot.donation_id) if lot else None
        if not d or d.status != "approved" or lot.status != "open" or plan.placed > unplaced(w, lot):
            return english("That plan is out of date. Ask for a new one.")
        need: dict[str, int] = {}
        for p in plan.drops:
            v, r = w.volunteers[p.volunteer_id], w.recipients[p.recipient_id]
            need[r.id] = need.get(r.id, 0) + p.meals
            why = planner.refuse_recipient(w, r, d) or (need[r.id] > room_left(w, r) and "has no room") or (lot.place != "vehicle" and planner.refuse_volunteer(w, v, d))
            if why:
                return english("That plan is out of date. Ask for a new one.")
        return ""

    def check_proposals(self) -> None:
        """A plan waiting for approval must still be possible. If it isn't, plan again."""
        w = self.w
        for p in list(w.proposals.values()):
            good = [x for x in p.plans if not self.stale(x) and w.clock - p.at < min(d.spare_min for d in x.drops)]
            if not any(x.id == p.plan_id for x in good):
                del w.proposals[p.id]
                self.trigger(m("The plan waiting for approval no longer works, so the agent is planning again."))
            elif len(good) < len(p.plans):
                keep = {x.id for x in good}
                p.plans, p.options = good, [o for o in p.options if o["plan_id"] in keep]
                self.on_change()

    async def approve(self, proposal_id: str, plan_id: str = "") -> bool:
        """The coordinator accepts the agent's plan, or picks another of the checked ones. True if they overruled it."""
        w = self.w
        p = w.proposals.get(proposal_id)
        plan = p and next((x for x in p.plans if x.id == (plan_id or p.plan_id)), None)
        if not plan:
            raise Refused(m("That plan is no longer available. A new one is on its way."))
        del w.proposals[proposal_id]
        run = next((r for r in w.runs if r.id == p.run_id), None)
        try:
            drops = await self.assign(plan, run)
        except Refused:
            self.trigger(m("The plan waiting for approval no longer works, so the agent is planning again."))
            raise Refused(m("That plan is no longer available. A new one is on its way.")) from None
        for x in w.drops.values():
            if x.status == "cancelled" and x.donation_id == w.lots[p.lot_id].donation_id:
                x.replaced = True
        other = plan.id != p.plan_id
        self.log("confirmed", m("Coordinator"), m("Chose a different plan") if other else m("Approved the new plan"), run)
        for x in drops:
            self.ask(x, run)
        if left := unplaced(w, w.lots[p.lot_id]):
            self.trigger(m("{n} meals are still left after the approved plan.", n=left))
        return other

    def ask(self, drop: Drop, run: Optional[AgentRun] = None) -> None:
        if drop.status != "asking" or drop.asked:
            return
        drop.asked, drop.asked_at = True, self.w.clock
        self.on_change()

    def ask_room(self, recipient_id: str, meals: int) -> Ask:
        w = self.w
        r = w.recipients[recipient_id]
        if not r.open:
            raise Refused(english("{who} is closed.", who=r.name))
        if any(a.recipient_id == recipient_id for a in w.asks.values()):
            raise Refused(english("{who} was already asked for more room.", who=r.name))
        if meals <= 0:
            raise Refused(english("Ask for at least one meal."))
        a = Ask(id=w.next("Q"), recipient_id=recipient_id, meals=meals, asked_at=w.clock)
        w.asks[a.id] = a
        self.on_change()
        return a

    def reply_room(self, ask_id: str, meals: int) -> None:
        w = self.w
        a = w.asks[ask_id]
        if a.reply != "pending":
            return
        r = w.recipients[a.recipient_id]
        a.agreed = max(0, min(meals, a.meals))
        a.reply = "yes" if a.agreed else "no"
        r.capacity += a.agreed
        if a.agreed:
            self.log("reply", r.name, m("Can make room for {n} more meals", n=a.agreed))
            self.trigger(m("{who} agreed to take {n} more meals.", who=r.name, n=a.agreed))
        else:
            self.log("reply", r.name, m("Cannot take any more meals"))
            self.trigger(m("{who} has no extra room.", who=r.name))

    def reply(self, drop_id: str, side: str, yes: bool, meals: Optional[int] = None) -> None:
        w = self.w
        x = w.drops[drop_id]
        if x.status != "asking":
            raise Refused(m("This request is no longer open."))
        v, r = w.volunteers[x.volunteer_id], w.recipients[x.recipient_id]
        who = v.name if side == "volunteer" else r.name
        if not yes:
            setattr(x, f"{side}_reply", "no")
            self.log("reply", who, m("Said no to {n} meals", n=x.meals))
            self.release(x, m("{who} said no", who=who))
            self._no_more(v if side == "volunteer" else r, m("said no today"))
            self.trigger(m("{who} said no to {n} meals ({id}).", who=who, n=x.meals, id=x.id))
            return
        if side == "recipient" and meals is not None and 0 < meals < x.meals:
            self.log("reply", who, m("Can take {n} of {total} meals", n=meals, total=x.meals))
            r.capacity = max(0, r.capacity - (x.meals - meals))
            x.meals = meals
            self.trigger(m("{who} can only take {n} meals, so some food needs another home.", who=who, n=meals))
        setattr(x, f"{side}_reply", "yes")
        if x.volunteer_reply == x.recipient_reply == "yes":
            x.status = "confirmed"
            self.log("confirmed", "Rescue", m("{who} will take {n} meals to {place}", who=v.name, n=x.meals, place=r.name))
        self.on_change()

    def _no_more(self, who, reason: str) -> None:
        """Someone turned us down. They keep any trip already agreed, but are not asked again."""
        w = self.w
        if isinstance(who, Volunteer):
            if planner.current_drops(w, who.id):
                who.no_more = True
            else:
                who.status = "offline"
            return
        coming = sum(x.meals for x in w.drops.values() if x.recipient_id == who.id and x.status in ACTIVE)
        if coming or who.received:
            who.capacity = who.received + coming
        else:
            who.open, who.closed_reason = False, reason

    def set_capacity(self, recipient_id: str, meals: int) -> None:
        """A shelter changes its mind about how much it can serve. Anything over that needs another home."""
        w = self.w
        r = w.recipients[recipient_id]
        r.capacity = max(meals, r.received)
        self.log("note", r.name, m("Can take {n} meals today", n=meals))
        coming = sorted((x for x in w.drops.values() if x.recipient_id == r.id and x.status in ACTIVE), key=lambda x: (x.status in CARRYING, -x.eta))
        extra = 0
        while coming and r.received + sum(x.meals for x in coming) > r.capacity:
            x = coming.pop(0)
            extra += x.meals
            self.release(x, m("{who} has less room", who=r.name))
        if extra:
            self.trigger(m("{who} has less room than before; {n} meals need another destination.", who=r.name, n=extra))

    # ---- things that go wrong --------------------------------------------------------------------
    def release(self, x: Drop, reason: str) -> None:
        """Stop a drop. Its food stays wherever it is and becomes unplaced again."""
        if x.status not in ACTIVE:
            return
        carrying = planner.on_board(x)
        x.status, x.cancel_reason = "cancelled", reason
        w = self.w
        for y in w.drops.values():  # a later trip that was waiting on this one
            if y.after == x.id and y.status in ACTIVE:
                if carrying:  # the food on board needs a new home first, so plan the later trip again too
                    self.release(y, reason)
                else:
                    v, lot = w.volunteers[y.volunteer_id], w.lots[y.lot_id]
                    y.after, y.pickup_route = None, self.router.quick((v.lat, v.lng), (lot.lat, lot.lng))
        self.on_change()

    def volunteer_cancels(self, volunteer_id: str) -> None:
        w = self.w
        v = w.volunteers[volunteer_id]
        mine = [x for x in planner.current_drops(w, v.id) if not planner.on_board(x)]
        if any(planner.on_board(x) for x in planner.current_drops(w, v.id)):
            if not mine:
                raise Refused(m("{who} is already carrying the food. Report a breakdown instead.", who=v.name))
            v.no_more = True  # finishes the delivery on board, but gives up the next one
        else:
            v.status = "offline"
        self.log("trouble", v.name, m("Can't make it"))
        for x in mine:
            self.release(x, m("{who} cancelled", who=v.name))
        if mine:
            self.trigger(m("{who} cancelled before collecting {n} meals.", who=v.name, n=sum(x.meals for x in mine)))

    def breakdown(self, volunteer_id: str) -> None:
        w = self.w
        v = w.volunteers[volunteer_id]
        v.status = "broken"
        mine = planner.current_drops(w, v.id)
        for x in mine:
            self.release(x, m("{who}'s vehicle broke down", who=v.name))
        stranded = 0
        for lot in w.lots.values():
            if lot.place == "vehicle" and lot.volunteer_id == v.id and lot.status == "open" and lot.meals:
                lot.place, lot.lat, lot.lng = "roadside", v.lat, v.lng
                stranded += lot.meals
        self.log("trouble", v.name, m("Broke down with {n} meals on board", n=stranded) if stranded else m("Broke down"))
        if mine or stranded:
            self.trigger(m("{who}'s vehicle broke down; {n} meals are stranded at the roadside.", who=v.name, n=stranded) if stranded
                         else m("{who}'s vehicle broke down before collecting the food.", who=v.name))

    def close_shelter(self, recipient_id: str, reason: str = "closed for today") -> None:
        w = self.w
        r = w.recipients[recipient_id]
        r.open, r.closed_reason = False, reason
        self.log("trouble", r.name, m("Can't take food today: {why}", why=reason))
        mine = [x for x in w.drops.values() if x.recipient_id == r.id and x.status in ACTIVE]
        for x in mine:
            self.release(x, m("{who} closed", who=r.name))
        if mine:
            self.trigger(m("{who} closed unexpectedly; {n} meals need another destination.", who=r.name, n=sum(x.meals for x in mine)))

    def jam_at(self, lat: float, lng: float, factor: float = 4, minutes: float = 40) -> None:
        """A jam somebody placed on the map by hand."""
        w = self.w
        w.jam = Jam(lat=lat, lng=lng, radius_km=.9, factor=factor, until=w.clock + minutes)
        self.log("trouble", "Traffic", m("Heavy jam reported on the map"))
        self._after_jam([x for x in w.drops.values() if x.status in ACTIVE and x.drop_route])

    def jam_road(self, drop_id: Optional[str] = None, factor: float = 4, minutes: float = 40) -> None:
        w = self.w
        moving = [x for x in w.drops.values() if x.status in ACTIVE and x.drop_route]
        x = w.drops.get(drop_id) if drop_id else max(moving, key=lambda x: x.eta, default=None)
        if x is None:
            raise Refused(english("Nothing is on the road yet."))
        done = x.elapsed / x.drop_route.minutes if x.status == "to_dropoff" and x.drop_route.minutes else 0
        lat, lng = at_fraction(x.drop_route.points, done + (1 - done) * .55)
        w.jam = Jam(lat=lat, lng=lng, radius_km=.9, factor=factor, until=w.clock + minutes)
        self.log("trouble", "Traffic", m("Heavy jam reported on the map"))
        self._after_jam(moving)

    def _after_jam(self, moving: list[Drop]) -> None:
        w = self.w
        self.check_times()
        if moving and not any(d.risk_flagged for d in moving):
            spare = min((w.donations[d.donation_id].deadline - d.eta - HANDOVER_MIN for d in moving if d.status in ACTIVE), default=0)
            self.log("note", "Rescue", m("Every delivery is still on time, with {n} minutes to spare. No change needed.", n=f"{spare:.0f}"))

    def temperature(self, lot_id: str, raw: Optional[float], source: str = "probe") -> None:
        w = self.w
        lot = w.lots[lot_id]
        d = w.donations[lot.donation_id]
        value = safety.probe_reading(raw)
        w.readings.append(Reading(at=w.clock, donation_id=d.id, lot_id=lot.id, temp_c=value, source=source))
        del w.readings[:-600]
        if value is None:
            if not lot.probe_fault:
                lot.probe_fault, lot.temp_c = True, None
                self.log("trouble", "Temperature probe", m("No usable reading. The food must be measured by hand before handover"))
            return
        lot.probe_fault, lot.temp_c = False, value
        if lot.status == "open" and lot.meals and safety.temp_ok(d.storage, value) is False:
            self.hold(lot, m("Temperature reached {t} °C, but needs {band}", t=f"{value:g}", band=safety.band(d.storage)))

    def hold(self, lot: Lot, reason: str) -> None:
        lot.status, lot.hold_reason = "held", reason
        meals = lot.meals
        for x in list(self.w.drops.values()):
            if x.lot_id == lot.id and x.status in ACTIVE:
                self.release(x, reason)
        self.log("blocked", "Safety rules", m("Stopped {n} meals. {why}", n=meals, why=reason))
        self.trigger(m("Safety rules stopped {n} meals (lot {id}). {why}.", n=meals, id=lot.id, why=reason))

    async def has_plan(self, lot: Lot) -> Optional[Plan]:
        found = await planner.plan(self.w, lot, self.router, "speed")
        return found if found.placed else None

    async def dispose(self, lot_id: str, reason: str) -> Disposal:
        """Send food that cannot reach people to composting or biogas, never to animals."""
        w = self.w
        lot = w.lots[lot_id]
        if lot.status in ("disposal", "done"):
            raise Refused(english("This food is already closed."))
        if lot.status == "open":
            found = await self.has_plan(lot)
            if found:
                raise Refused(english("{n} of these meals can still reach people. Plan those first.", n=found.placed))
            if any(a.reply == "pending" for a in w.asks.values()):
                raise Refused(english("A shelter has not answered yet. Wait for the reply."))
        meals = lot.meals if lot.status == "held" else unplaced(w, lot)
        if meals <= 0:
            raise Refused(english("There is no food left to send."))
        site = min(w.processors.values(), key=lambda p: km((p.lat, p.lng), (lot.lat, lot.lng)))
        record = Disposal(lot_id=lot.id, donation_id=lot.donation_id, meals=meals, processor_id=site.id, reason=reason, at=w.clock)
        w.disposals.append(record)
        lot.meals -= meals
        lot.status = "disposal" if lot.meals == 0 else "open"
        self.log("disposal", "Waste recovery", m("{n} meals marked Food for Disposal and sent to {place}", n=meals, place=site.name))
        self.close_finished()
        return record

    # ---- handover --------------------------------------------------------------------------------
    def receive(self, recipient_id: str, code: str, meals: int, temp_c: Optional[float]) -> Drop:
        w = self.w
        code = code.strip().upper().split("/")[-1]
        x = next((x for x in w.drops.values() if x.token == code and x.status in ACTIVE), None)
        if x is None:
            raise Refused(m("That code doesn't match a delivery on its way."))
        r = w.recipients[recipient_id]
        if x.recipient_id != r.id:
            raise Refused(m("This box is for {place}.", place=w.recipients[x.recipient_id].name))
        if x.status != "arrived":
            raise Refused(m("This box hasn't arrived yet. It is due at {time}.", time=when(x.eta)))
        d, lot = w.donations[x.donation_id], w.lots[x.lot_id]
        if w.clock > d.deadline:
            self.hold(lot, m("The {time} time limit has passed", time=when(d.deadline)))
            raise Refused(m("The time limit has passed, so this food can't be served."))
        reading = safety.probe_reading(temp_c if temp_c is not None else lot.temp_c)
        ok = safety.temp_ok(d.storage, reading)
        if ok is None:
            raise Refused(m("The probe has no reading. Measure the food and enter its temperature."))
        if ok is False:
            self.temperature(lot.id, reading, "shelter")
            raise Refused(m("The food is at {t} °C and needs {band}, so it can't be served.", t=f"{reading:g}", band=safety.band(d.storage)))
        if not 0 <= meals <= x.meals:
            raise Refused(m("Enter a number from 0 to {n}.", n=x.meals))
        x.status, x.delivered_at, x.received_meals, x.received_temp = "delivered", w.clock, meals, reading
        lot.meals -= x.meals
        if lot.meals == 0:
            lot.status = "done"
        r.received += meals
        r.unmet_meals, r.days_since_last = max(0, r.unmet_meals - meals), 0
        short = x.meals - meals
        self.log("delivered", r.name, m("Confirmed {n} meals. {short} missing", n=meals, short=short) if short else m("Confirmed {n} meals", n=meals))
        self.close_finished()
        return x

    def close_finished(self) -> None:
        w = self.w
        for d in w.donations.values():
            lots = [l for l in w.lots.values() if l.donation_id == d.id]
            if d.status == "approved" and lots and all(l.status in ("done", "disposal") for l in lots):
                d.status = "closed"
                got = sum(x.received_meals or 0 for x in w.drops.values() if x.donation_id == d.id)
                self.log("done", "Rescue", m("{id} finished: {n} of {total} meals reached people", id=d.id, n=got, total=d.meals))

    # ---- time ------------------------------------------------------------------------------------
    def _needs(self, x: Drop) -> float:
        """Minutes from setting off to the shelter's door, without any jam."""
        return (x.pickup_route.minutes if x.pickup_route else 0) + LOAD_MIN + (x.drop_route.minutes if x.drop_route else 0)

    def refresh_eta(self, x: Drop) -> None:
        w = self.w
        drop_min = minutes_left(x.drop_route.points, x.drop_route.minutes, x.elapsed if x.status == "to_dropoff" else 0, w.jam, w.clock) if x.drop_route else 0
        pick_min = minutes_left(x.pickup_route.points, x.pickup_route.minutes, x.elapsed if x.status == "to_pickup" else 0, w.jam, w.clock) if x.pickup_route else 0
        if x.status in ("asking", "confirmed"):
            begin = w.clock
            if x.after and x.after in w.drops and w.drops[x.after].status in ACTIVE:
                begin = max(begin, w.drops[x.after].eta + HANDOVER_MIN)
            wait = 0 if x.in_vehicle or x.status == "confirmed" else max(0, planner.ASK_MIN - (w.clock - (x.asked_at or w.clock)))
            x.eta = begin + (drop_min if x.in_vehicle else wait + pick_min + LOAD_MIN + drop_min)
        elif x.status == "to_pickup":
            x.eta = w.clock + pick_min + LOAD_MIN + drop_min
        elif x.status == "loading":
            x.eta = w.clock + max(0, LOAD_MIN - x.elapsed) + drop_min
        elif x.status == "to_dropoff":
            x.eta = w.clock + drop_min
        elif x.status == "arrived":
            x.eta = x.arrived_at or w.clock
        if x.status not in ("arrived", "delivered", "cancelled"):
            x.eta = max(x.eta, w.recipients[x.recipient_id].opens_at)

    def check_times(self) -> None:
        w = self.w
        for x in list(w.drops.values()):
            if x.status not in ACTIVE:
                continue
            self.refresh_eta(x)
            d = w.donations[x.donation_id]
            if x.status != "arrived" and x.eta + HANDOVER_MIN > d.deadline and not x.risk_flagged:
                x.risk_flagged = True
                r = w.recipients[x.recipient_id]
                self.log("trouble", "Rescue", m("{n} meals would reach {place} at {time}, too late", n=x.meals, place=r.name, time=when(x.eta)))
                self.trigger(m("{n} meals to {place} ({id}) would now arrive at {time}, after the {limit} limit.", n=x.meals, place=r.name, id=x.id, time=when(x.eta), limit=when(d.deadline)))

    def step(self, dt: float) -> None:
        """Move the world forward by dt minutes."""
        w = self.w
        w.clock += dt
        now = time.time()
        for x in list(w.drops.values()):
            if x.status == "asking" and x.asked:
                self._simulated_replies(x, now)
            if x.status in ACTIVE:
                self._move(x, dt, now)
        for a in list(w.asks.values()):
            r = w.recipients[a.recipient_id]
            waited = w.clock - a.asked_at
            if a.reply == "pending" and now > r.human_until and waited >= 2.5:
                self.reply_room(a.id, r.stretch)
            elif a.reply == "pending" and waited > REPLY_LIMIT * 2:
                self.reply_room(a.id, 0)
        for lot in w.lots.values():
            d = w.donations[lot.donation_id]
            if lot.status == "open" and lot.meals and not lot.probe_fault and lot.temp_c is not None and d.storage == "hot":
                before = lot.temp_c
                self._cool(lot, before - COOLING * dt)
            if lot.status == "open" and lot.meals and d.deadline and w.clock > d.deadline:
                self.hold(lot, m("The {time} time limit has passed", time=when(d.deadline)))
        if w.jam and w.clock >= w.jam.until:
            w.jam = None
            self.log("note", "Traffic", m("The jam has cleared"))
        self.check_times()
        self.check_proposals()

    def _cool(self, lot: Lot, value: float) -> None:
        if int(lot.temp_c * 2) != int(value * 2):
            self.temperature(lot.id, round(value, 1))
        if lot.status == "open":
            lot.temp_c = value

    def _simulated_replies(self, x: Drop, now: float) -> None:
        w = self.w
        waited = w.clock - x.asked_at
        v, r = w.volunteers[x.volunteer_id], w.recipients[x.recipient_id]
        if x.volunteer_reply == "pending" and now > v.human_until and not v.silent and waited >= 1.2:
            self.reply(x.id, "volunteer", True)
        if x.status == "asking" and x.recipient_reply == "pending" and now > r.human_until and waited >= 2:
            self.reply(x.id, "recipient", True)
        if x.status == "asking" and waited > REPLY_LIMIT:
            who = v if x.volunteer_reply == "pending" else r
            self.log("trouble", who.name, m("No answer after {n} minutes", n=REPLY_LIMIT))
            self.release(x, m("{who} did not answer", who=who.name))
            if who is v:
                v.silent = True
            else:
                self._no_more(r, m("did not answer"))
            self.trigger(m("{who} did not answer about {n} meals.", who=who.name, n=x.meals))

    def _move(self, x: Drop, dt: float, now: float) -> None:
        w = self.w
        v = w.volunteers[x.volunteer_id]
        if x.status == "confirmed":
            if x.after and x.after in w.drops and w.drops[x.after].status in ACTIVE:
                return
            opens = w.recipients[x.recipient_id].opens_at
            if not x.in_vehicle and w.clock + self._needs(x) < opens - 5:
                return  # leave later rather than stand outside a locked door with the food
            x.status, x.elapsed = ("to_dropoff" if x.in_vehicle else "to_pickup"), 0
            if x.in_vehicle:
                x.picked_up_at = w.clock
            self.on_change()
        elif x.status == "to_pickup":
            if self._drive(x, x.pickup_route, dt):
                x.status, x.elapsed = "loading", 0
                self.on_change()
        elif x.status == "loading":
            x.elapsed += dt
            if x.elapsed >= LOAD_MIN:
                self._pick_up(x)
        elif x.status == "to_dropoff":
            done = self._drive(x, x.drop_route, dt)
            lot = w.lots[x.lot_id]
            lot.lat, lot.lng = v.lat, v.lng
            if done:
                x.status, x.arrived_at = "arrived", w.clock
                self.log("arrived", v.name, m("Reached {place} with {n} meals", place=w.recipients[x.recipient_id].name, n=x.meals))
        elif x.status == "arrived":
            r, lot = w.recipients[x.recipient_id], w.lots[x.lot_id]
            if now > r.human_until and w.clock - x.arrived_at >= SCAN_MIN and w.clock >= r.opens_at:
                d = w.donations[x.donation_id]
                by_hand = lot.temp_c if lot.temp_c is not None else (63.0 if d.storage == "hot" else 4.0)
                try:
                    self.receive(r.id, x.token, x.meals, by_hand)
                except Refused:
                    pass  # receive() has already logged and held the food

    def _drive(self, x: Drop, route, dt: float) -> bool:
        w = self.w
        v = w.volunteers[x.volunteer_id]
        x.elapsed += dt / slowdown((v.lat, v.lng), w.jam, w.clock)
        done = x.elapsed >= route.minutes
        v.lat, v.lng = route.points[-1] if done else at_fraction(route.points, x.elapsed / route.minutes)
        return done

    def _pick_up(self, x: Drop) -> None:
        w = self.w
        old, v = w.lots[x.lot_id], w.volunteers[x.volunteer_id]
        new = Lot(id=w.next("L"), donation_id=x.donation_id, meals=x.meals, place="vehicle", volunteer_id=v.id,
                  lat=v.lat, lng=v.lng, temp_c=old.temp_c, probe_fault=old.probe_fault)
        w.lots[new.id] = new
        old.meals -= x.meals
        if old.meals == 0:
            old.status = "done"
        x.lot_id, x.status, x.elapsed, x.picked_up_at = new.id, "to_dropoff", 0, w.clock
        self.log("picked_up", v.name, m("Collected {n} meals at {t} °C", n=x.meals, t=f"{new.temp_c:.1f}") if new.temp_c is not None else m("Collected {n} meals", n=x.meals))
