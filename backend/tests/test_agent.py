import json
import random

import httpx
import pytest

from foodrelay.agent import Agent, snapshot
from foodrelay.llm import Brain, Model, NoModel, for_provider, seconds
from foodrelay.models import ACTIVE, AgentRun
from foodrelay.planner import unplaced
from foodrelay.rescue import Refused
from foodrelay.routing import km
from foodrelay.tools import SPECS, Toolbox

from helpers import balance, make


class Script:
    """A stand-in model that replies from a list. Each item is text, a list of calls, or a function."""
    models = [Model("fake", "", "")]

    def __init__(self, *replies):
        self.replies, self.seen = list(replies), []

    async def chat(self, messages, tools, *_, **__):
        self.seen.append(messages)
        if not self.replies:
            raise NoModel("script ended")
        r = self.replies.pop(0)
        r = r(messages) if callable(r) else r
        if isinstance(r, str):
            return {"role": "assistant", "content": r}, "fake"
        return {"role": "assistant", "content": "", "tool_calls": [
            {"id": f"c{i}", "type": "function", "function": {"name": n, "arguments": json.dumps(a)}} for i, (n, a) in enumerate(r)]}, "fake"


def approved():
    r = make()
    r.sign_off("FR-1001", "Kavitha Rao", True)
    return r


def take(r):
    t, r.w.triggers = r.w.triggers, []
    return t


async def play(r, agent, minutes=100, breaker=None):
    for i in range(int(minutes * 2)):
        if r.w.triggers:
            await agent.handle(take(r))
        if breaker:
            breaker(i)
        r.step(.5)
    return r


async def test_model_compares_plans_then_acts():
    r = approved()
    lot = next(iter(r.w.lots))
    last = lambda m: json.loads(m[-1]["content"])["options"][-1]["plan_id"]  # noqa: E731
    brain = Script([("allocate_food", {"lot_id": lot})], lambda m: [("assign_volunteer", {"plan_id": last(m), "reason": "It is quicker."})])
    run = await Agent(r, brain).handle(take(r))
    assert run.by == "model" and run.requests == 2 and "500 meals are assigned" in run.summary
    assert sum(x.meals for x in r.w.drops.values() if x.asked) == 500
    assert any(s.args.get("reason") == "It is quicker." for s in run.steps)


async def test_asking_for_room_first_does_not_end_the_run_early():
    r = approved()
    lot = next(iter(r.w.lots))
    last = lambda m: json.loads(m[-1]["content"])["options"][0]["plan_id"]  # noqa: E731
    brain = Script([("allocate_food", {"lot_id": lot})], [("request_extra_capacity", {"recipient_id": "gokulam", "meals": 10})],
                   [("allocate_food", {"lot_id": lot})], lambda m: [("assign_volunteer", {"plan_id": last(m), "reason": "x"})])
    run = await Agent(r, brain).handle(take(r))
    assert run.by == "model" and run.requests == 4


async def test_rules_finish_a_rescue_when_no_model_answers():
    r = approved()
    await play(r, Agent(r, Script()))
    assert r.w.donations["FR-1001"].status == "closed" and balance(r) == 500
    assert sum(x.received_meals or 0 for x in r.w.drops.values()) == 500
    assert all(run.by == "rules" and run.note for run in r.w.runs)


async def test_news_that_changes_nothing_costs_no_request():
    r = approved()
    brain = Script()
    await Agent(r, brain).handle(take(r))
    asked = len(brain.seen)
    run = await Agent(r, brain).handle(["Gokulam Community Kitchen agreed to take 10 more meals."])
    assert len(brain.seen) == asked and run.summary.startswith("Nothing needs to change") and not run.steps


async def test_reasons_shown_to_people_have_no_internal_names():
    r = approved()
    lot = next(iter(r.w.lots))
    run = AgentRun(id="R", at=0, trigger="")
    box = Toolbox(r, run)
    plan = (await box.call("allocate_food", {"lot_id": lot}))["options"][0]["plan_id"]
    await box.call("assign_volunteer", {"plan_id": plan, "reason": f"Plan {plan} has the best need_score."})
    assert run.steps[-1].args["reason"] == "Plan has the best need score."


@pytest.mark.parametrize("reason,kept", [
    ("Gokulam has waited longest, and this still leaves {spare} minutes.", True), ("ಗೋಕುಲಂ ಹೆಚ್ಚು ದಿನ ಕಾದಿದೆ, {spare} ನಿಮಿಷ ಉಳಿಯುತ್ತದೆ.", True),
    ("Bannimantap has waited longest, and this still leaves {spare} minutes.", False), ("Gokulam has waited 30 days.", False), ("", False)])
async def test_a_reason_must_match_the_plan_it_explains(reason, kept):
    r = approved()
    run = AgentRun(id="R", at=0, trigger="")
    box = Toolbox(r, run)
    option = (await box.call("allocate_food", {"lot_id": next(iter(r.w.lots))}))["options"][0]
    said = reason.format(spare=option["spare_min"])
    await box.call("assign_volunteer", {"plan_id": option["plan_id"], "reason": said})
    assert (run.steps[-1].args["reason"] == said) is kept and run.steps[-1].args["reason"]


async def test_model_that_does_nothing_is_backed_up():
    r = approved()
    run = await Agent(r, Script("Everything looks fine!")).handle(take(r))
    assert run.by == "both" and "fine" not in run.summary
    assert sum(x.meals for x in r.w.drops.values() if x.status in ACTIVE) == 500


async def test_model_cannot_break_a_rule():
    r = approved()
    lot = next(iter(r.w.lots))
    box = Toolbox(r, AgentRun(id="R", at=0, trigger=""))
    assert "refused" in await box.call("stop_rescue", {"lot_id": lot, "reason": "simpler"})
    assert "error" in await box.call("assign_volunteer", {"plan_id": "P999"})
    assert "error" in await box.call("approve_food", {"donation_id": "FR-1001"})
    assert "error" in await box.call("allocate_food", {})
    assert not any("approve" in name or "deadline" in str(spec) and "set" in name for name, spec in SPECS.items())
    r.hold(r.w.lots[lot], "test hold")
    assert (await box.call("allocate_food", {"lot_id": lot}))["options"] == []


@pytest.mark.parametrize("seed", range(40))
async def test_any_run_of_disasters_ends_safely(seed):
    """Break things at random and check the promises that matter."""
    rng = random.Random(seed)
    r = approved()

    seen = {}

    def one_vehicle_one_place():
        for v in r.w.volunteers.values():
            moving = [x for x in r.w.drops.values() if x.volunteer_id == v.id and x.status in ("to_pickup", "loading", "to_dropoff", "arrived")]
            assert len(moving) <= 1, (v.name, [(x.id, x.status, x.after, x.in_vehicle) for x in moving])
            jump = km(seen.get(v.id, (v.lat, v.lng)), (v.lat, v.lng))
            assert jump < .8, f"{v.name} jumped {jump:.1f} km"
            seen[v.id] = (v.lat, v.lng)

    def breaker(i):
        one_vehicle_one_place()
        if rng.random() > .07:
            return
        w = r.w
        kind = rng.choice(["cancel", "breakdown", "close", "jam", "cold", "probe", "silent"])
        moving = [x for x in w.drops.values() if x.status in ACTIVE]
        if not moving:
            return
        x = rng.choice(moving)
        try:
            if kind == "cancel":
                r.volunteer_cancels(x.volunteer_id)
            elif kind == "breakdown":
                r.breakdown(x.volunteer_id)
            elif kind == "close":
                r.close_shelter(x.recipient_id)
            elif kind == "jam":
                r.jam_road(x.id)
            elif kind == "silent":
                w.volunteers[x.volunteer_id].silent = True
            elif x.status == "to_dropoff":
                r.temperature(x.lot_id, 45 if kind == "cold" else -127)
        except Refused:
            pass
        assert balance(r) == 500

    await play(r, Agent(r, Script()), 110, breaker)
    w = r.w
    assert balance(r) == 500
    assert w.donations["FR-1001"].status == "closed", [(l.id, l.status, l.meals, unplaced(w, l)) for l in w.lots.values()]
    for x in w.drops.values():
        if x.status == "delivered":
            assert x.delivered_at <= w.donations["FR-1001"].deadline and x.received_temp >= 60
    for s in w.recipients.values():
        assert s.received <= s.capacity


async def test_snapshot_is_small_enough_for_the_free_tier():
    r = approved()
    assert len(snapshot(r, take(r))) < 2400


async def test_brain_moves_to_the_next_model_when_one_is_out_of_requests():
    def reply(request):
        if json.loads(request.content)["model"] == "a":
            return httpx.Response(429, headers={"retry-after": "60"}, json={})
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})
    brain = Brain([Model("a", "http://x/a", "k"), Model("b", "http://x/b", "k")], httpx.AsyncClient(transport=httpx.MockTransport(reply)))
    assert (await brain.chat([], []))[1] == "b"
    assert not brain.models[0].ready(0, __import__("time").time() + 30)
    brain.models[1].blocked_until = 9e12
    with pytest.raises(NoModel):
        await brain.chat([], [])


def test_gemini_signatures_go_back_only_to_gemini():
    signed = {"role": "assistant", "content": "", "tool_calls": [{"id": "1", "extra_content": {"google": {"thought_signature": "s"}}}, {"id": "2"}]}
    assert for_provider([signed], "groq")[0]["tool_calls"] == [{"id": "1"}, {"id": "2"}]
    back = for_provider([signed], "gemini")[0]["tool_calls"]
    assert back[0]["extra_content"]["google"]["thought_signature"] == "s" and back[1]["extra_content"]


def test_reset_times_are_understood():
    assert seconds("14m24s") == 864 and seconds("4.5s") == 4.5 and seconds("750ms") == .75 and seconds("12") == 12


@pytest.mark.parametrize("neediest", [True, False])
async def test_a_reason_may_only_single_out_the_shelter_that_needs_it_most(neediest):
    """A live run said the shelter fed yesterday had "waited longer" than one that had waited nine days."""
    from foodrelay.planner import need_score
    r = approved()
    run, lot = AgentRun(id="R", at=0, trigger=""), next(iter(r.w.lots))
    box = Toolbox(r, run)
    await box.call("allocate_food", {"lot_id": lot})
    plan = next(p for p in r.w.plans.values() if len({need_score(r.w.recipients[d.recipient_id]) for d in p.drops}) > 1)
    shelters = sorted((r.w.recipients[d.recipient_id] for d in plan.drops), key=need_score)
    said = f"{shelters[-1 if neediest else 0].area.split()[0]} has waited longer."
    await box.call("assign_volunteer", {"plan_id": next(i for i, p in r.w.plans.items() if p is plan), "reason": said})
    assert (run.steps[-1].args["reason"] == said) is neediest
