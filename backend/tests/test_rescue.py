import pytest

from foodrelay import planner
from foodrelay.models import ACTIVE
from foodrelay.rescue import Refused

from helpers import balance, make, place_all, run


async def started():
    r = make()
    r.sign_off("FR-1001", "Kavitha Rao", True)
    r.w.triggers.clear()
    await place_all(r)
    return r


def status(r, name):
    return [x for x in r.w.drops.values() if x.status == name]


async def test_whole_rescue_delivers_every_meal_before_the_deadline():
    r = await started()
    assert run(r, 90, lambda w: w.donations["FR-1001"].status == "closed")
    done = status(r, "delivered")
    assert sum(x.received_meals for x in done) == 500
    assert all(x.delivered_at <= r.w.donations["FR-1001"].deadline for x in done)


async def test_no_food_moves_without_a_sign_off():
    r = make()
    assert not r.w.lots
    with pytest.raises(Refused):
        r.sign_off("FR-1001", "  ", True)


async def test_supervisor_can_shorten_but_not_extend_the_limit():
    r = make()
    assert r.sign_off("FR-1001", "K", True, deadline=2000).deadline == 930
    r = make()
    assert r.sign_off("FR-1001", "K", True, deadline=900).deadline == 900


async def test_cancellation_frees_the_food_and_wakes_the_agent():
    r = await started()
    run(r, 5)
    x = next(x for x in r.w.drops.values() if x.status in ("confirmed", "to_pickup"))
    r.volunteer_cancels(x.volunteer_id)
    assert x.status == "cancelled" and r.w.triggers and balance(r) == 500
    assert sum(planner.unplaced(r.w, l) for l in r.w.lots.values()) >= x.meals
    await place_all(r)
    assert all(y.volunteer_id != x.volunteer_id for y in r.w.drops.values() if y.status in ACTIVE)


async def test_breakdown_strands_food_at_the_roadside_and_another_vehicle_collects_it():
    r = await started()
    assert run(r, 60, lambda w: any(x.status == "to_dropoff" and x.elapsed > 1 for x in w.drops.values()))
    x = status(r, "to_dropoff")[0]
    r.breakdown(x.volunteer_id)
    lot = r.w.lots[x.lot_id]
    assert lot.place == "roadside" and lot.meals == x.meals and balance(r) == 500
    plan = await planner.plan(r.w, lot, r.router, "speed")
    assert plan.placed > 0 and all(d.volunteer_id != x.volunteer_id for d in plan.drops)
    await r.assign(plan)
    assert balance(r) == 500


async def test_shelter_closing_mid_drive_redirects_the_same_driver():
    r = await started()
    assert run(r, 60, lambda w: any(x.status == "to_dropoff" for x in w.drops.values()))
    x = status(r, "to_dropoff")[0]
    r.close_shelter(x.recipient_id)
    lot = r.w.lots[x.lot_id]
    assert lot.place == "vehicle" and planner.unplaced(r.w, lot) == x.meals
    plan = await planner.plan(r.w, lot, r.router, "speed")
    assert {d.volunteer_id for d in plan.drops} <= {x.volunteer_id}
    assert all(d.recipient_id != x.recipient_id for d in plan.drops)


async def test_cold_food_is_held_and_never_delivered():
    r = await started()
    assert run(r, 60, lambda w: any(x.status == "to_dropoff" for x in w.drops.values()))
    x = status(r, "to_dropoff")[0]
    r.temperature(x.lot_id, 51)
    lot = r.w.lots[x.lot_id]
    assert lot.status == "held" and x.status == "cancelled"
    with pytest.raises(Refused):
        await r.assign(await planner.plan(r.w, lot, r.router))
    await r.dispose(lot.id, "too cold")
    assert lot.status == "disposal" and balance(r) == 500


async def test_faulty_probe_is_not_read_as_a_temperature():
    r = await started()
    assert run(r, 60, lambda w: any(x.status == "to_dropoff" for x in w.drops.values()))
    x = status(r, "to_dropoff")[0]
    r.temperature(x.lot_id, -127.0)
    lot = r.w.lots[x.lot_id]
    assert lot.status == "open" and lot.probe_fault
    r.w.recipients[x.recipient_id].human_until = 9e12
    assert run(r, 60, lambda w: x.status == "arrived")
    with pytest.raises(Refused, match="Measure the food"):
        r.receive(x.recipient_id, x.token, x.meals, None)
    r.receive(x.recipient_id, x.token, x.meals, 63)
    assert x.status == "delivered"


async def test_good_food_cannot_be_thrown_away():
    r = make()
    r.sign_off("FR-1001", "K", True)
    lot = next(iter(r.w.lots.values()))
    with pytest.raises(Refused, match="can still reach people"):
        await r.dispose(lot.id, "easier")


async def test_wrong_shelter_wrong_code_and_early_scan_are_refused():
    r = await started()
    run(r, 5)
    x = next(x for x in r.w.drops.values() if x.status in ACTIVE)
    other = next(k for k in r.w.recipients if k != x.recipient_id)
    for args in ((x.recipient_id, "ZZZ", 1, 65), (other, x.token, 1, 65), (x.recipient_id, x.token, x.meals, 65)):
        with pytest.raises(Refused):
            r.receive(*args)


async def test_late_food_is_held_even_if_the_vehicle_is_at_the_door():
    r = await started()
    for s in r.w.recipients.values():
        s.human_until = 9e12  # real people who never scan
    for x in list(r.w.drops.values()):
        r.reply(x.id, "recipient", True)
    run(r, 100)
    assert not status(r, "delivered")
    assert all(l.status != "open" for l in r.w.lots.values() if l.meals)
    assert balance(r) == 500


async def test_silence_counts_as_no():
    r = make()
    for v in r.w.volunteers.values():
        v.human_until = 9e12
    r.sign_off("FR-1001", "K", True)
    r.w.triggers.clear()
    made = await place_all(r)
    run(r, 6)
    assert all(x.status == "cancelled" for x in made) and r.w.triggers


async def test_jam_on_the_road_moves_the_arrival_time():
    r = await started()
    run(r, 5)
    x = max((x for x in r.w.drops.values() if x.status in ACTIVE), key=lambda x: x.eta)
    before = x.eta
    r.jam_road(x.id)
    assert x.eta > before
