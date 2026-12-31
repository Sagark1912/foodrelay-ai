"""Finds who can carry what to whom. Every limit here is hard: the AI picks between plans, not around them."""
from __future__ import annotations

from dataclasses import dataclass, field
from itertools import permutations
from typing import Optional

from .models import ACTIVE, CARRYING, Donation, Lot, Plan, PlanDrop, Recipient, Volunteer, World, hhmm
from .routing import Point, Router, at_fraction, minutes_left
from .safety import ARRIVAL_BUFFER, registration_valid

ASK_MIN = 4       # time allowed for people to answer
LOAD_MIN = 7      # collecting and checking the food
HANDOVER_MIN = 2  # unloading and the QR check
TRIP_COST = 12    # an extra trip must save at least this many minutes
MAX_STATES = 20000
PRIORITIES = ("fairness", "speed", "fewest_trips")


@dataclass
class Carrier:
    id: str
    start: Point
    ready_at: float
    capacity: int
    after: Optional[str] = None
    loaded: bool = False


@dataclass
class Stop:
    id: str
    at: Point
    room: int
    need: float
    opens_at: float = 0
    closes_at: float = 1440


@dataclass
class Problem:
    meals: int
    pickup: Point
    latest: float
    carriers: list[Carrier]
    stops: list[Stop]
    minutes: dict[tuple[Point, Point], float]
    skipped: list[str] = field(default_factory=list)


def need_score(r: Recipient) -> int:
    """0 to 100: how badly this shelter has been missed lately."""
    unmet = min(r.unmet_meals / max(r.people, 1), 1.5) / 1.5
    return round(100 * (0.6 * unmet + 0.4 * min(r.days_since_last / 14, 1)))


def room_left(w: World, r: Recipient) -> int:
    coming = sum(d.meals for d in w.drops.values() if d.recipient_id == r.id and d.status in ACTIVE)
    return max(0, r.capacity - r.received - coming)


def unplaced(w: World, lot: Lot) -> int:
    if lot.status != "open":
        return 0
    return lot.meals - sum(d.meals for d in w.drops.values() if d.lot_id == lot.id and d.status in ACTIVE)


def current_drops(w: World, volunteer_id: str) -> list:
    return [d for d in w.drops.values() if d.volunteer_id == volunteer_id and d.status in ACTIVE]


def on_board(d) -> bool:
    return d.in_vehicle or d.status in CARRYING


def position(w: World, v: Volunteer) -> Point:
    return v.lat, v.lng


def share(total: int, limits: dict[str, int], weights: dict[str, float]) -> dict[str, int]:
    """Split meals in proportion to need, never above a shelter's limit, with no meal lost to rounding."""
    out = {k: 0 for k in limits}
    left = min(total, sum(limits.values()))
    while left > 0:
        open_ = [k for k in limits if out[k] < limits[k]]
        weight = sum(max(weights[k], 1) for k in open_)
        given = 0
        for k in sorted(open_, key=lambda k: -weights[k]):
            add = min(limits[k] - out[k], int(left * max(weights[k], 1) / weight))
            out[k] += add
            given += add
        if given == 0:
            for k in sorted(open_, key=lambda k: -weights[k])[:left]:
                out[k] += 1
                given += 1
        left -= given
    return out


def eta(p: Problem, c: Carrier, s: Stop) -> Optional[float]:
    if c.loaded:
        arrive = c.ready_at + p.minutes[c.start, s.at]
    else:
        arrive = c.ready_at + p.minutes[c.start, p.pickup] + LOAD_MIN + p.minutes[p.pickup, s.at]
    arrive = max(arrive, s.opens_at)
    if arrive + HANDOVER_MIN > min(p.latest, s.closes_at):
        return None
    return arrive


def solve(p: Problem, priority: str) -> list[PlanDrop]:
    if p.meals <= 0:
        return []
    loaded = [c for c in p.carriers if c.loaded]
    if loaded:
        return _reroute(p, loaded[0], priority)
    return _soonest(p) if priority == "speed" else _dispatch(p, priority)


def _soonest(p: Problem) -> list[PlanDrop]:
    """Place as many meals as possible with the earliest possible last arrival."""
    best = _dispatch(p, "speed")
    goal = sum(d.meals for d in best)
    times = sorted({t for c in p.carriers for s in p.stops if (t := eta(p, c, s)) is not None})
    low, high = 0, len(times) - 1
    while low < high:
        mid = (low + high) // 2
        found = _dispatch(p, "speed", before=times[mid])
        if goal and sum(d.meals for d in found) == goal:
            best, high = found, mid
        else:
            low = mid + 1
    return best


def _reroute(p: Problem, c: Carrier, priority: str) -> list[PlanDrop]:
    """Food already in a moving vehicle: up to three stops, one after another."""
    best, best_key = [], None
    for n in range(1, min(3, len(p.stops)) + 1):
        for order in permutations(p.stops, n):
            left, now, here, drops = p.meals, c.ready_at, c.start, []
            for s in order:
                arrive = max(now + p.minutes[here, s.at], s.opens_at)
                take = min(left, s.room)
                if take <= 0 or arrive + HANDOVER_MIN > min(p.latest, s.closes_at):
                    break
                drops.append(PlanDrop(recipient_id=s.id, volunteer_id=c.id, meals=take, eta=arrive,
                                      spare_min=p.latest - arrive - HANDOVER_MIN, after=c.after if not drops else None))
                left, now, here = left - take, arrive + HANDOVER_MIN, s.at
            if len(drops) < n:
                continue
            need = sum({s.id: s.need for s in order}[d.recipient_id] * d.meals for d in drops)
            placed = p.meals - left
            key = (placed, need, -now) if priority == "fairness" else (placed, -now, need)
            if best_key is None or key > best_key:
                best, best_key = drops, key
    return best


def _dispatch(p: Problem, priority: str, before: float = 1e9) -> list[PlanDrop]:
    stops = p.stops
    options: list[tuple[Carrier, list[tuple[int, float]]]] = []
    for c in p.carriers:
        reach = [(i, t) for i, s in enumerate(stops) if (t := eta(p, c, s)) is not None and t <= before]
        if reach:
            options.append((c, reach))
    trip_cost = TRIP_COST * (4 if priority == "fewest_trips" else 1)
    # state: meals each stop can receive so far -> cheapest set of trips that gets there
    states: dict[tuple[int, ...], tuple[float, tuple]] = {tuple(0 for _ in stops): (0.0, ())}
    for c, reach in options:
        grown = dict(states)
        for loads, (cost, trips) in states.items():
            for i, t in reach:
                new = min(stops[i].room, loads[i] + c.capacity)
                if new == loads[i]:
                    continue
                nxt = loads[:i] + (new,) + loads[i + 1:]
                spent = cost + (t - c.ready_at) + trip_cost + (0.5 * (c.ready_at - min(o.ready_at for o, _ in options)))
                if nxt not in grown or spent < grown[nxt][0]:
                    grown[nxt] = (spent, trips + ((c, i, t),))
        if len(grown) > MAX_STATES:
            grown = dict(sorted(grown.items(), key=lambda kv: (-min(sum(kv[0]), p.meals), kv[1][0]))[:MAX_STATES])
        states = grown

    needs = {s.id: s.need for s in stops}
    best, best_key = None, None
    for loads, (cost, trips) in states.items():
        placed = min(sum(loads), p.meals)
        if not placed:
            continue
        limits = {s.id: load for s, load in zip(stops, loads) if load}
        if priority == "fairness":
            shares = share(placed, limits, needs)
            reach = sum(needs[k] * shares[k] for k in shares)
            key = (placed, reach - 6 * cost)
        else:
            key = (placed, -cost)
        if best_key is None or key > best_key:
            best, best_key = (limits, trips, placed), key
    if best is None:
        return []
    limits, trips, placed = best
    if priority == "fairness":
        shares = share(placed, limits, needs)
    else:  # fill the quickest shelters first
        quickest = {s.id: min((t for c, i, t in trips if stops[i].id == s.id), default=1e9) for s in stops}
        shares, left = {}, placed
        for k in sorted(limits, key=lambda k: quickest[k]):
            shares[k] = min(limits[k], left)
            left -= shares[k]
    drops = []
    for i, s in enumerate(stops):
        left = shares.get(s.id, 0)
        for c, _, t in sorted((x for x in trips if x[1] == i), key=lambda x: x[2]):
            take = min(left, c.capacity)
            if take:
                drops.append(PlanDrop(recipient_id=s.id, volunteer_id=c.id, meals=take, eta=t,
                                      spare_min=p.latest - t - HANDOVER_MIN, after=c.after))
                left -= take
    return sorted(drops, key=lambda d: d.eta)


def refuse_recipient(w: World, r: Recipient, donation: Donation) -> Optional[str]:
    if not registration_valid(r.registration, r.registration_ok):
        return "not registered"
    if not r.open:
        return r.closed_reason or "closed"
    if r.closes_at <= w.clock:
        return f"closed at {hhmm(r.closes_at)}"
    if donation.deadline and r.opens_at > donation.deadline:
        return f"opens at {hhmm(r.opens_at)}, after the deadline"
    if r.veg_only and donation.veg is False:
        return "vegetarian food only"
    clash = [a for a in donation.allergens if a in r.avoids]
    if clash:
        return f"cannot take {', '.join(clash)}"
    if room_left(w, r) <= 0:
        return "no room left"
    return None


def refuse_volunteer(w: World, v: Volunteer, donation: Donation) -> Optional[str]:
    if v.status == "broken":
        return "vehicle broken down"
    if v.status == "offline":
        return "not available"
    if v.no_more:
        return "not taking another trip"
    if not v.checklist_ok:
        return "hygiene checklist not done"
    if donation.storage in ("hot", "chilled") and not v.insulated:
        return "no insulated box"
    if v.silent:
        return "did not answer"
    if any(l.volunteer_id == v.id and l.place == "vehicle" and l.meals and (l.status == "held" or unplaced(w, l) > 0)
           for l in w.lots.values()):
        return "still carrying other food"
    if len(current_drops(w, v.id)) > 1:
        return "already has two trips"
    return None


async def frame(w: World, lot: Lot, router: Router, skip_recipients=(), skip_volunteers=()) -> Problem:
    donation = w.donations[lot.donation_id]
    pickup: Point = (lot.lat, lot.lng)
    skipped, stops, carriers = [], [], []
    for r in w.recipients.values():
        why = "skipped by the agent" if r.id in skip_recipients else refuse_recipient(w, r, donation)
        if why:
            skipped.append(f"{r.name}: {why}")
        else:
            stops.append(Stop(r.id, (r.lat, r.lng), room_left(w, r), need_score(r), r.opens_at, r.closes_at))
    if lot.place == "vehicle" and lot.volunteer_id:
        v = w.volunteers[lot.volunteer_id]
        # food already on board is dropped off in turn, after any stop this vehicle is already making
        stops_ahead = [d for d in current_drops(w, v.id) if on_board(d)]
        if stops_ahead:
            last = max(stops_ahead, key=lambda d: d.eta)
            r = w.recipients[last.recipient_id]
            carriers.append(Carrier(v.id, (r.lat, r.lng), last.eta + HANDOVER_MIN, v.capacity, after=last.id, loaded=True))
        else:
            carriers.append(Carrier(v.id, position(w, v), w.clock, v.capacity, loaded=True))
    else:
        for v in w.volunteers.values():
            why = "skipped by the agent" if v.id in skip_volunteers else refuse_volunteer(w, v, donation)
            if why:
                skipped.append(f"{v.name}: {why}")
                continue
            busy = current_drops(w, v.id)
            if busy:
                last = max(busy, key=lambda d: d.eta)
                r = w.recipients[last.recipient_id]
                carriers.append(Carrier(v.id, (r.lat, r.lng), last.eta + HANDOVER_MIN, v.capacity, after=last.id))
            else:
                carriers.append(Carrier(v.id, position(w, v), w.clock + ASK_MIN, v.capacity))
    starts = [c.start for c in carriers] + [pickup]
    ends = [s.at for s in stops] + [pickup]
    if carriers and carriers[0].loaded:
        starts += [s.at for s in stops]
    minutes = await router.matrix(starts, ends)
    if w.jam and w.clock < w.jam.until:
        minutes = {(a, b): minutes_left([a, b], m, 0, w.jam, w.clock) for (a, b), m in minutes.items()}
    latest = (donation.deadline or w.clock) - ARRIVAL_BUFFER
    return Problem(unplaced(w, lot), pickup, latest, carriers, stops, minutes, skipped)


async def plan(w: World, lot: Lot, router: Router, priority: str = "fairness", skip_recipients=(), skip_volunteers=()) -> Plan:
    p = await frame(w, lot, router, skip_recipients, skip_volunteers)
    drops = solve(p, priority)
    placed = sum(d.meals for d in drops)
    return Plan(id=w.next("P"), lot_id=lot.id, priority=priority, drops=drops, placed=placed,
                unplaced=p.meals - placed, skipped=p.skipped)


async def who_could_stretch(w: World, lot: Lot, router: Router) -> list[tuple[Recipient, int]]:
    """Shelters worth asking for more room: open, reachable in time, and not asked before."""
    asked = {a.recipient_id for a in w.asks.values()}
    p = await frame(w, lot, router)
    seen = {s.id for s in p.stops}
    extra = []
    for r in w.recipients.values():
        if r.id in asked or (r.id not in seen and refuse_recipient(w, r, w.donations[lot.donation_id]) != "no room left"):
            continue
        extra.append(r)
    if not extra or p.meals <= 0:
        return []
    starts = [c.start for c in p.carriers] + [p.pickup]
    minutes = await router.matrix(starts, [(r.lat, r.lng) for r in extra] + [p.pickup])
    out = []
    for r in extra:
        s = Stop(r.id, (r.lat, r.lng), p.meals, need_score(r), r.opens_at, r.closes_at)
        reach = [c for c in p.carriers if eta(Problem(p.meals, p.pickup, p.latest, [], [], minutes), c, s) is not None]
        if reach:
            out.append((r, min(p.meals, max(c.capacity for c in reach))))
    return sorted(out, key=lambda x: -need_score(x[0]))


__all__ = ["Carrier", "Problem", "Stop", "at_fraction", "eta", "frame", "need_score", "plan", "room_left",
           "share", "solve", "unplaced", "who_could_stretch"]
