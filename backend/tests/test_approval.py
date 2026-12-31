"""After something goes wrong, a new plan waits for a person."""
import random

import httpx
import pytest

from foodrelay.agent import Agent
from foodrelay.app import create_app
from foodrelay.llm import Brain
from foodrelay.models import ACTIVE
from foodrelay.planner import unplaced
from foodrelay.rescue import Refused
from foodrelay.routing import Router
from foodrelay.store import SqliteStore

from helpers import balance
from test_agent import approved, take


async def cancelled():
    r = approved()
    r.w.approval = True
    agent = Agent(r, Brain([]))
    await agent.handle(take(r))
    assert not r.w.proposals and r.w.drops  # the supervisor's sign-off already covers the first plan
    x = max(r.w.drops.values(), key=lambda x: x.meals)
    r.volunteer_cancels(x.volunteer_id)
    before = set(r.w.drops)
    run = await agent.handle(take(r))
    return r, agent, run, x, before


async def test_nothing_moves_until_the_coordinator_approves():
    r, _, run, x, before = await cancelled()
    p, = r.w.proposals.values()
    assert set(r.w.drops) == before and "Waiting for the coordinator" in run.summary
    assert p.before[0]["volunteer_id"] == x.volunteer_id and sum(b["meals"] for b in p.before) == x.meals
    assert await r.approve(p.id) is False
    new = [d for d in r.w.drops.values() if d.id not in before]
    assert sum(d.meals for d in new) == x.meals and all(d.asked for d in new) and x.replaced and balance(r) == 500


async def test_the_coordinator_can_pick_another_checked_plan():
    r, _, _, _, _ = await cancelled()
    p, = r.w.proposals.values()
    other = next(o["plan_id"] for o in p.options if o["plan_id"] != p.plan_id)
    assert await r.approve(p.id, other) is True
    with pytest.raises(Refused):
        await r.approve(p.id)  # a second click does nothing


async def test_a_plan_that_stopped_working_is_never_committed():
    r, agent, _, _, before = await cancelled()
    p, = r.w.proposals.values()
    r.close_shelter(p.plans[[x.id for x in p.plans].index(p.plan_id)].drops[0].recipient_id)
    r.step(.25)
    assert p.id not in r.w.proposals and r.w.triggers
    await agent.handle(take(r))
    assert r.w.proposals and set(r.w.drops) == before


@pytest.mark.parametrize("seed", range(12))
async def test_random_trouble_with_a_slow_coordinator(seed):
    rng, r = random.Random(seed), approved()
    r.w.approval = True
    agent = Agent(r, Brain([]))
    for _ in range(260):
        if r.w.triggers:
            await agent.handle(take(r))
        if r.w.proposals and rng.random() < .1:
            p = next(iter(r.w.proposals.values()))
            try:
                await r.approve(p.id, rng.choice([x.id for x in p.plans]))
            except Refused:
                pass
        moving = [x for x in r.w.drops.values() if x.status in ACTIVE and x.status != "arrived"]
        if moving and rng.random() < .04:
            x = rng.choice(moving)
            try:
                rng.choice([lambda: r.volunteer_cancels(x.volunteer_id), lambda: r.breakdown(x.volunteer_id), lambda: r.close_shelter(x.recipient_id)])()
            except Refused:
                pass
        r.step(.5)
        assert balance(r) == 500 and all(unplaced(r.w, l) >= 0 for l in r.w.lots.values())
        for s in r.w.recipients.values():
            assert s.received <= max(s.capacity, s.received if s.stretch else 0)
    for x in r.w.drops.values():
        assert x.status != "delivered" or x.delivered_at <= r.w.donations[x.donation_id].deadline


@pytest.fixture
async def api(tmp_path):
    app = create_app(Router(cache={}, online=False), Brain([]), SqliteStore(str(tmp_path / "t.db")), approval=True)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://t") as c:
        c.sessions = app.state.sessions
        yield c


async def test_the_website_can_approve_and_the_choice_is_kept_for_learning(api):
    sid = (await api.post("/api/sessions")).json()["id"]
    await api.post(f"/api/s/{sid}/donations/FR-1001/sign", json={"name": "Kavitha Rao"})
    s = api.sessions.live[sid]
    s.w.paused = True
    await s.agent.handle(take(s.rescue))
    await api.post(f"/api/s/{sid}/break", json={"kind": "cancel"})
    await s.agent.handle(take(s.rescue))
    p, = (await api.get(f"/api/s/{sid}")).json()["proposals"]
    assert "plans" not in p
    assert (await api.post(f"/api/s/{sid}/proposals/{p['id']}/approve", json={})).status_code == 200
    assert (await api.post(f"/api/s/{sid}/proposals/{p['id']}/approve", json={})).status_code == 409
    status = (await api.get("/api/adaption/status")).json()
    assert status["configured"] is False and status["now_deciding"] == "rules" and status["totals"]["decisions"] == 1 and status["totals"]["requests"] == 0
    saved = api.sessions.brain.log.db.execute("select example from ai_feedback").fetchone()[0]
    assert "imran" not in saved.lower() and "gokulam" not in saved.lower()
    assert (await api.post("/api/adaption/check")).status_code == 503


async def test_turning_approval_off_lets_the_waiting_plan_go(api):
    sid = (await api.post("/api/sessions")).json()["id"]
    await api.post(f"/api/s/{sid}/donations/FR-1001/sign", json={"name": "Kavitha Rao"})
    s = api.sessions.live[sid]
    s.w.paused = True
    await s.agent.handle(take(s.rescue))
    s.rescue.volunteer_cancels("ravi")
    await s.agent.handle(take(s.rescue))
    assert s.w.proposals and (await api.post(f"/api/s/{sid}/approval", json={"on": False})).status_code == 200
    assert not s.w.proposals and not unplaced(s.w, next(iter(s.w.lots.values())))
