import random

from foodrelay import planner
from foodrelay.planner import Carrier, Problem, Stop

HUB = (0.0, 0.0)


def problem(meals, carriers, stops, latest=100, minutes=5):
    pts = [c.start for c in carriers] + [s.at for s in stops] + [HUB]
    return Problem(meals, HUB, latest, carriers, stops, {(a, b): (0 if a == b else minutes) for a in pts for b in pts})


def van(i, cap, **kw):
    return Carrier(f"v{i}", (1.0, float(i)), 0, cap, **kw)


def stop(i, room, need=50.0, **kw):
    return Stop(f"r{i}", (2.0, float(i)), room, need, **kw)


def test_five_hundred_meals_split_within_every_limit():
    p = problem(500, [van(1, 220), van(2, 130), van(3, 200), van(4, 90)], [stop(1, 200), stop(2, 180), stop(3, 120)])
    for priority in planner.PRIORITIES:
        drops = planner.solve(p, priority)
        assert sum(d.meals for d in drops) == 500, priority


def test_limits_hold_on_random_networks():
    rng = random.Random(4)
    for _ in range(60):
        cs = [van(i, rng.choice([40, 90, 130, 200])) for i in range(rng.randint(1, 6))]
        ss = [stop(i, rng.randint(10, 220), rng.randint(1, 100)) for i in range(rng.randint(1, 5))]
        meals = rng.randint(20, 700)
        p = problem(meals, cs, ss)
        placed = set()
        for priority in planner.PRIORITIES:
            drops = planner.solve(p, priority)
            assert all(d.meals > 0 for d in drops)
            assert len({d.volunteer_id for d in drops}) == len(drops)
            for c in cs:
                assert sum(d.meals for d in drops if d.volunteer_id == c.id) <= c.capacity
            for s in ss:
                assert sum(d.meals for d in drops if d.recipient_id == s.id) <= s.room
            placed.add(sum(d.meals for d in drops))
        assert len(placed) == 1 and placed.pop() <= min(meals, sum(s.room for s in ss))


def test_nothing_is_planned_past_the_deadline():
    assert planner.solve(problem(100, [van(1, 200)], [stop(1, 200)], latest=15), "speed") == []
    assert planner.solve(problem(100, [van(1, 200)], [stop(1, 200, opens_at=200)], latest=100), "speed") == []


def test_fairness_favours_the_shelter_in_greater_need():
    p = problem(100, [van(1, 100), van(2, 100)], [stop(1, 100, 90), stop(2, 100, 10)])
    drops = planner.solve(p, "fairness")
    got = {d.recipient_id: d.meals for d in drops}
    assert got["r1"] > got.get("r2", 0)


def test_fastest_means_the_earliest_last_arrival():
    rng = random.Random(9)
    for _ in range(40):
        cs = [Carrier(f"v{i}", (1.0, float(i)), rng.choice([0, 0, 25]), rng.choice([90, 130, 200])) for i in range(5)]
        ss = [stop(i, rng.randint(60, 200), rng.randint(1, 100)) for i in range(3)]
        p = problem(rng.randint(100, 400), cs, ss)
        last = {k: max((d.eta for d in planner.solve(p, k)), default=0) for k in planner.PRIORITIES}
        assert last["speed"] <= min(last.values())


def test_idle_drivers_beat_a_second_trip_when_speed_matters():
    p = problem(180, [Carrier("busy", (1.0, 0.0), 30, 200, after="D1"), van(1, 100), van(2, 100)], [stop(1, 180)])
    assert {d.volunteer_id for d in planner.solve(p, "speed")} == {"v1", "v2"}
    assert {d.volunteer_id for d in planner.solve(p, "fewest_trips")} == {"busy"}


def test_loaded_vehicle_visits_two_shelters_when_one_is_too_small():
    p = problem(200, [van(1, 220, loaded=True)], [stop(1, 150), stop(2, 60)])
    drops = planner.solve(p, "speed")
    assert sum(d.meals for d in drops) == 200 and len(drops) == 2 and drops[1].eta > drops[0].eta


def test_share_keeps_every_meal():
    rng = random.Random(1)
    for _ in range(200):
        limits = {str(i): rng.randint(1, 200) for i in range(rng.randint(1, 6))}
        total = rng.randint(1, 900)
        got = planner.share(total, limits, {k: rng.randint(0, 100) for k in limits})
        assert sum(got.values()) == min(total, sum(limits.values())) and all(got[k] <= limits[k] for k in got)
