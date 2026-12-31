"""One test for each bug found on 25 December 2026, so none of them can come back."""

from foodrelay import planner
from foodrelay.models import ACTIVE, Donation
from foodrelay.rescue import when

from helpers import balance, make, place_all, run
from test_api import api, begin, drive  # noqa: F401


async def started():
    r = make()
    r.sign_off("FR-1001", "K", True)
    r.w.triggers.clear()
    await place_all(r, "fairness")
    return r


async def test_saying_no_to_one_delivery_does_not_close_the_shelter():
    r = await started()
    by = {}
    for x in r.w.drops.values():
        by.setdefault(x.recipient_id, []).append(x)
    one, two = next(v for v in by.values() if len(v) > 1)[:2]
    r.reply(two.id, "volunteer", True)
    r.reply(two.id, "recipient", True)
    r.reply(one.id, "recipient", False)
    s = r.w.recipients[one.recipient_id]
    assert s.open and two.status == "confirmed" and planner.room_left(r.w, s) == 0


async def with_second_trip():
    r = await started()
    assert run(r, 60, lambda w: any(x.status == "to_dropoff" for x in w.drops.values()))
    first = next(x for x in r.w.drops.values() if x.status == "to_dropoff")
    lot = next(l for l in r.w.lots.values() if l.place == "donor")
    d = Donation(**{**r.w.donations["FR-1001"].model_dump(), "id": "FR-2", "meals": 60, "status": "needs_info", "report": None})
    r.add_donation(d)
    r.sign_off("FR-2", "K", True)
    lot = next(l for l in r.w.lots.values() if l.donation_id == "FR-2")
    others = [v for v in r.w.volunteers if v != first.volunteer_id]
    plan = await planner.plan(r.w, lot, r.router, "speed", skip_volunteers=others)
    second = (await r.assign(plan))[0]
    r.ask(second)
    assert second.after and second.volunteer_id == first.volunteer_id
    return r, first, second


async def test_declining_a_second_trip_keeps_the_first():
    r, first, second = await with_second_trip()
    r.reply(second.id, "volunteer", False)
    v = r.w.volunteers[first.volunteer_id]
    assert v.status == "available" and first.status == "to_dropoff" and second.status == "cancelled"
    lot = r.w.lots[second.lot_id]
    assert v.id not in {d.volunteer_id for d in (await planner.plan(r.w, lot, r.router, "speed")).drops}


async def test_a_driver_on_the_road_can_cancel_only_the_next_trip():
    r, first, second = await with_second_trip()
    r.volunteer_cancels(first.volunteer_id)
    assert first.status == "to_dropoff" and second.status == "cancelled" and r.w.volunteers[first.volunteer_id].status == "available"


async def test_food_waits_until_a_shelter_opens():
    r = make()
    r.add_donation(Donation(id="FR-3", donor_id="canteen", item="Curd rice", meals=60, veg=True, allergens_known=True, prepared_at=800, storage="chilled",
                            temp_c=4, unserved=True, packed=True, away_from_waste=True))
    r.sign_off("FR-3", "K", True)
    for s in r.w.recipients.values():
        s.open = s.id == "bannimantap"
    lot = next(l for l in r.w.lots.values() if l.donation_id == "FR-3")
    for x in await r.assign(await planner.plan(r.w, lot, r.router, "speed")):
        r.ask(x)
    assert run(r, 400, lambda w: w.donations["FR-3"].status == "closed")
    assert all(x.arrived_at >= 1080 - 6 and x.delivered_at >= 1080 for x in r.w.drops.values())


def test_a_limit_after_midnight_says_tomorrow():
    assert when(1500) == "1:00 am tomorrow" and when(900) == "3:00 pm"


async def test_lowering_capacity_sends_the_extra_meals_elsewhere():
    r = await started()
    run(r, 4)
    x = max((x for x in r.w.drops.values() if x.status in ACTIVE), key=lambda x: x.meals)
    r.set_capacity(x.recipient_id, 10)
    s = r.w.recipients[x.recipient_id]
    assert sum(y.meals for y in r.w.drops.values() if y.recipient_id == s.id and y.status in ACTIVE) <= 10
    assert r.w.triggers and balance(r) == 500


async def test_rejecting_the_first_donation_still_opens_the_agent_panel(api):  # noqa: F811
    sid = (await api.post("/api/sessions")).json()["id"]
    await api.post(f"/api/s/{sid}/donations/FR-1001/sign", json={"name": "K", "approve": False})
    s = api.sessions.live[sid]
    assert s.w.started
    assert await drive(s, lambda: s.w.disposals)
    assert sum(d.meals for d in s.w.disposals) == 500


async def test_passport_dates_roll_over_at_midnight(api):  # noqa: F811
    sid, s = await begin(api)
    d = (await api.post(f"/api/s/{sid}/donations", json={"donor_id": "canteen", "item": "Curd rice", "meals": 60, "veg": True, "allergens": [], "prepared_at": 780,
         "storage": "chilled", "temp_c": 4, "unserved": True, "packed": True, "away_from_waste": True})).json()
    p = (await api.get(f"/api/s/{sid}/passport/{d['id']}")).json()
    made, eat = dict(p["label"])["Prepared"].split(",")[0], dict(p["label"])["Eat before"].split(",")[0]
    assert eat > made


async def test_each_donation_knows_its_own_first_plan(api):  # noqa: F811
    sid, s = await begin(api)
    await drive(s, lambda: any(x.status == "to_pickup" for x in s.w.drops.values()))
    first = {x.id for x in s.w.drops.values()}
    await api.post(f"/api/s/{sid}/break", json={"kind": "cancel"})
    assert await drive(s, lambda: s.w.donations["FR-1001"].status == "closed")
    view = (await api.get(f"/api/s/{sid}")).json()
    assert {x["id"] for x in view["drops"] if x["first_plan"]} == first and view["totals"]["trouble"] >= 1


async def test_filling_in_the_gaps_replaces_the_unfinished_donation(api):  # noqa: F811
    sid, s = await begin(api)
    body = {"donor_id": "canteen", "item": "Curd rice", "meals": 60}
    d = (await api.post(f"/api/s/{sid}/donations", json=body)).json()
    assert d["status"] == "needs_info"
    again = (await api.post(f"/api/s/{sid}/donations", json={**body, "meals": 70, "replaces": d["id"]})).json()
    assert list(s.w.donations) == ["FR-1001", again["id"]] and again["meals"] == 70
    assert (await api.post(f"/api/s/{sid}/donations", json={**body, "replaces": "FR-1001"})).status_code == 200 and "FR-1001" in s.w.donations


