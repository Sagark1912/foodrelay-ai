"""Predicts surplus from past events and finds kitchens that keep cooking too much.

The history is sample data, generated once from a fixed seed. The methods are simple on purpose: a
kitchen manager can see which past events a forecast rests on.
"""
from __future__ import annotations

import math
import random
from dataclasses import asdict, dataclass
from datetime import date, timedelta
from functools import lru_cache

KINDS = {"wedding": ("hall", 1.10, "Vegetable pulao"), "reception": ("hall", 1.12, "Bisi bele bath"),
         "canteen": ("canteen", 1.06, "Rice and sambar"), "buffet": ("restaurant", 1.09, "Chapati and curry")}


@dataclass
class Past:
    day: str
    donor_id: str
    kind: str
    dish: str
    guests: int
    confirmed: float
    rain: bool
    cooked: int
    surplus: int


@lru_cache
def history() -> tuple[Past, ...]:
    rng, rows, first = random.Random(11), [], date(2026, 10, 1)
    for i in range(84):
        day = first + timedelta(days=i)
        plans = []
        if day.weekday() in (4, 5, 6):
            plans.append(("wedding", rng.randrange(300, 900, 10)))
        if day.weekday() == 6 or rng.random() < .15:
            plans.append(("reception", rng.randrange(200, 600, 10)))
        if day.weekday() < 5:
            plans.append(("canteen", rng.randrange(260, 420, 10)))
        if day.weekday() >= 5:
            plans.append(("buffet", rng.randrange(120, 260, 10)))
        for kind, guests in plans:
            donor, extra, dish = KINDS[kind]
            confirmed, rain = round(rng.uniform(.72, .98), 2), rng.random() < .22
            came = guests * min(1, confirmed * rng.uniform(.97, 1.05) * (.93 if rain and kind != "canteen" else 1))
            cooked = round(guests * extra)
            rows.append(Past(day.isoformat(), donor, kind, dish, guests, confirmed, rain, cooked, max(0, round(cooked - came * rng.uniform(.96, 1.03)))))
    return tuple(rows)


EVENTS = [
    {"id": "e1", "name": "Wedding dinner", "kind": "wedding", "donor_id": "hall", "guests": 620, "confirmed": .81, "rain": False, "when": "Tomorrow, 9:00 pm"},
    {"id": "e2", "name": "College lunch", "kind": "canteen", "donor_id": "canteen", "guests": 360, "confirmed": .90, "rain": False, "when": "Tomorrow, 2:00 pm"},
    {"id": "e3", "name": "Reception, rain expected", "kind": "reception", "donor_id": "hall", "guests": 420, "confirmed": .78, "rain": True, "when": "Sunday, 9:30 pm"},
    {"id": "e4", "name": "Sunday buffet", "kind": "buffet", "donor_id": "restaurant", "guests": 200, "confirmed": .94, "rain": False, "when": "Sunday, 3:00 pm"},
]


def _distance(e: dict, p: Past) -> float:
    return abs(e["confirmed"] - p.confirmed) * 12 + abs(math.log(e["guests"] / p.guests)) * .6 + (e["rain"] != p.rain) * .8


def _neighbours(e: dict, rows, k: int = 7) -> list[Past]:
    return sorted((p for p in rows if p.kind == e["kind"]), key=lambda p: _distance(e, p))[:k]


def predict(e: dict, rows=None) -> dict:
    near = _neighbours(e, history() if rows is None else rows)
    rates = sorted(p.surplus / p.guests for p in near)
    mid = sum(rates) / len(rates)
    return {"expected": round(mid * e["guests"]), "low": round(rates[1] * e["guests"]), "high": round(rates[-2] * e["guests"]),
            "similar": [{"day": p.day, "guests": p.guests, "surplus": p.surplus} for p in near[:4]]}


@lru_cache
def accuracy() -> dict:
    """Leave each past event out, forecast it from the rest, and compare with a plain average."""
    rows, ours, plain, inside = history(), [], [], 0
    for i, p in enumerate(rows):
        rest = rows[:i] + rows[i + 1:]
        f = predict(asdict(p), rest)
        same = [q.surplus / q.guests for q in rest if q.kind == p.kind]
        ours.append(abs(f["expected"] - p.surplus))
        plain.append(abs(sum(same) / len(same) * p.guests - p.surplus))
        inside += f["low"] <= p.surplus <= f["high"]
    n = len(rows)
    return {"events": n, "typical_error": round(sum(ours) / n), "average_error": round(sum(plain) / n), "in_range": round(100 * inside / n)}


def forecast() -> dict:
    return {"events": [{**e, **predict(e)} for e in EVENTS], "accuracy": accuracy()}


def waste() -> list[dict]:
    """How much less each kitchen could cook, chosen on the first nine weeks and checked on the last three."""
    out = []
    split = history()[int(len(history()) * .75)].day
    for kind, (donor, _, dish) in KINDS.items():
        rows = [p for p in history() if p.kind == kind]
        learn, test = [p for p in rows if p.day < split], [p for p in rows if p.day >= split]
        spare = sorted(p.surplus / p.cooked for p in learn)
        cut = max(0, math.floor((spare[max(0, int(len(spare) * .05))] - .01) * 100) / 100)
        fed = sum(p.surplus >= p.cooked * cut for p in test)
        out.append({"donor_id": donor, "kind": kind, "dish": dish, "events": len(rows), "average_surplus": round(sum(p.surplus for p in rows) / len(rows)),
                    "surplus_rate": round(100 * sum(p.surplus for p in rows) / sum(p.cooked for p in rows)), "cut_percent": round(cut * 100),
                    "checked_on": len(test), "enough_food": fed, "meals_saved": round(sum(min(p.surplus, p.cooked * cut) for p in test)),
                    "recent": [{"day": p.day, "cooked": p.cooked, "surplus": p.surplus} for p in rows[-10:]]})
    return sorted(out, key=lambda r: -r["meals_saved"])
