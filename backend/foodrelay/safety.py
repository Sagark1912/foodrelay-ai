"""Safety rules. Plain code decides here; the AI can read a result but can never change it.

Clause numbers refer to the FSSAI Food Safety and Standards (Recovery and Distribution of Surplus
Food) Regulations, 2019. Those regulations give no hours and no hot-holding temperature: the only
number is that a refrigerator stays below 7 C. Every other limit below is a house policy that the
responsible supervisor signs, and the interface labels it that way.
"""
from __future__ import annotations

import re
from typing import Optional

from .messages import english, m
from .models import Check, Donation, Donor, SafetyReport, hhmm

HOUSE = "House policy"
POLICY = {
    # storage: (lowest C, highest C, minutes allowed after cooking)
    "hot": (60.0, None, 240),
    "chilled": (None, 5.0, 1440),
    "ambient": (None, None, 120),
}
ARRIVAL_BUFFER = 10  # minutes kept free before the deadline
PROBE_ERROR_VALUES = (-127.0, 85.0)  # what a DS18B20 reports when it is unplugged or has just reset


def registration_valid(number: str, flag: bool) -> bool:
    return flag and bool(re.fullmatch(r"\d{14}|DEMO-[A-Z]+-\d+", number or ""))


def probe_reading(value: Optional[float]) -> Optional[float]:
    """A usable temperature, or None when the probe is missing or faulty."""
    if value is None or value in PROBE_ERROR_VALUES or not -40 <= value <= 110:
        return None
    return float(value)


def temp_ok(storage: str, temp: Optional[float]) -> Optional[bool]:
    low, high, _ = POLICY[storage]
    if low is None and high is None:
        return True
    if temp is None:
        return None
    return (low is None or temp >= low) and (high is None or temp <= high)


def band(storage: str) -> str:
    low, high, _ = POLICY[storage]
    if low is not None:
        return m("{t} °C or hotter", t=f"{low:g}")
    if high is not None:
        return m("{t} °C or colder", t=f"{high:g}")
    return english("no temperature limit")


def _when(minutes: float) -> str:
    return m("{time} tomorrow", time=hhmm(minutes)) if minutes >= 1440 else hhmm(minutes)


def check(donation: Donation, donor: Donor, clock: float) -> SafetyReport:
    d = donation
    checks: list[Check] = []

    def add(id: str, label: str, ok: Optional[bool], detail: str, source: str) -> None:
        checks.append(Check(id=id, label=label, ok=ok, detail=detail, source=source))

    reg = registration_valid(donor.registration, donor.registration_ok)
    add("registration", m("Donor is registered"), reg,
        donor.registration if reg else english("No valid food business registration"), "Reg. 5(1)")
    add("unserved", m("Food was never served to guests"), d.unserved,
        {True: m("Donor confirmed"), False: m("Already served, so it cannot be donated"),
         None: m("Ask the donor")}[d.unserved], "Reg. 2(1)(d)")
    add("packed", m("Packed in clean, covered containers"), d.packed,
        {True: m("Donor confirmed"), False: m("Food is not covered"), None: m("Ask the donor")}[d.packed],
        "Sch. I 1(2), 2(1)")
    add("waste", m("Kept away from waste"), d.away_from_waste,
        {True: m("Donor confirmed"), False: m("Stored with waste"), None: m("Ask the donor")}[d.away_from_waste],
        "Sch. I 1(4)")

    missing = [name for name, value in (
        ("food name", d.item), ("preparation time", d.prepared_at), ("veg or non-veg", d.veg)) if value in (None, "")]
    add("label", m("Label can be completed"), None if missing else True,
        m("Name, time or veg mark is missing") if missing else m("Name, source, dates, veg or non-veg"), "Reg. 6(3)")
    add("allergens", m("Allergens stated"), True if d.allergens_known else None,
        (", ".join(d.allergens).capitalize() or m("None declared")) if d.allergens_known else m("Ask the donor"), HOUSE)

    deadline = None
    basis = ""
    if d.storage is None:
        add("temperature", m("Kept at a safe temperature"), None, m("Ask how the food is stored"), HOUSE)
    else:
        ok = temp_ok(d.storage, d.temp_c)
        detail = m("Needs {band}", band=band(d.storage)) if d.temp_c is None and ok is None else (
            m("{t} °C, needs {band}", t=f"{d.temp_c:g}", band=band(d.storage)) if d.temp_c is not None and d.storage != "ambient"
            else m("Room temperature, so the time limit is short"))
        add("temperature", m("Kept at a safe temperature"), ok, detail,
            f"Sch. I 2(6), {HOUSE}" if d.storage == "chilled" else HOUSE)
    if d.storage is not None and d.prepared_at is not None:
        limit = POLICY[d.storage][2]
        deadline = d.prepared_at + limit
        basis = m("{n} hours after cooking at {time}", n=limit // 60, time=hhmm(d.prepared_at))
        if d.use_by is not None and d.use_by < deadline:
            deadline, basis = d.use_by, m("Donor's own use-by time")
        if d.prepared_at > clock + 1:
            add("time", m("Still inside its time limit"), False, m("Preparation time is in the future"), HOUSE)
        elif deadline - ARRIVAL_BUFFER <= clock:
            add("time", m("Still inside its time limit"), False, m("Limit was {time}", time=_when(deadline)), f"Reg. 5(3), {HOUSE}")
        else:
            add("time", m("Still inside its time limit"), True, m("Hand over by {time}: {why}", time=_when(deadline), why=basis),
                f"Reg. 5(3), {HOUSE}")
    else:
        add("time", m("Still inside its time limit"), None, m("Needs preparation time and storage"), HOUSE)

    if any(c.ok is False for c in checks):
        decision = "blocked"
    elif any(c.ok is None for c in checks) or d.meals <= 0:
        decision = "needs_info"
    else:
        decision = "ready"
    return SafetyReport(decision=decision, checks=checks, deadline=deadline, deadline_basis=basis)
