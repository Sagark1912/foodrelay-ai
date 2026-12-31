import asyncio
import time

import httpx
import pytest

from foodrelay.app import create_app
from foodrelay.llm import Brain
from foodrelay.models import ACTIVE
from foodrelay.routing import Router
from foodrelay.store import SqliteStore


@pytest.fixture
async def api(tmp_path):
    app = create_app(Router(cache={}, online=False), Brain([]), SqliteStore(str(tmp_path / "t.db")))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://t") as c:
        c.sessions = app.state.sessions
        yield c


async def begin(api):
    sid = (await api.post("/api/sessions")).json()["id"]
    r = await api.post(f"/api/s/{sid}/donations/FR-1001/sign", json={"name": "Kavitha Rao"})
    assert r.status_code == 200
    return sid, api.sessions.live[sid]


async def drive(s, until, minutes=120):
    """Move the clock by hand, so the test does not wait for real time."""
    s.w.paused = True
    for _ in range(minutes * 2):
        if s.w.triggers:
            t, s.w.triggers = s.w.triggers, []
            await s.agent.handle(t)
        if until():
            return True
        s.rescue.step(.5)
    return until()


async def test_a_rescue_from_sign_off_to_passport(api):
    sid, s = await begin(api)
    assert await drive(s, lambda: s.w.donations["FR-1001"].status == "closed")
    p = (await api.get(f"/api/s/{sid}/passport/FR-1001")).json()
    record = dict(p["record"])
    assert len(record) == 12 and record["Quantity distributed"] == "500 meals"
    assert [k for k, _ in p["label"]][:5] == ["Food", "Source", "Prepared", "Eat before", "Type"]


async def test_handover_codes_never_reach_the_shared_screens(api):
    sid, s = await begin(api)
    await drive(s, lambda: any(x.status in ACTIVE for x in s.w.drops.values()))
    body = (await api.get(f"/api/s/{sid}")).text
    for x in s.w.drops.values():
        assert x.token not in body
    assert "stretch" not in body
    x = next(x for x in s.w.drops.values() if x.status in ACTIVE)
    assert (await api.get(f"/api/s/{sid}/volunteer/{x.volunteer_id}/codes")).json()[x.id] == x.token


async def test_real_people_on_both_phones(api):
    sid, s = await begin(api)
    await drive(s, lambda: s.w.drops)
    x = next(iter(s.w.drops.values()))
    for side, pid in (("volunteer", x.volunteer_id), ("recipient", x.recipient_id)):
        assert (await api.post(f"/api/s/{sid}/{side}/{pid}/here")).status_code == 200
    for y in s.w.drops.values():
        s.w.recipients[y.recipient_id].human_until = s.w.volunteers[y.volunteer_id].human_until = time.time() + 999
    s.rescue.step(2.5)
    assert x.status == "asking"
    for y in list(s.w.drops.values()):
        for side in ("volunteer", "recipient"):
            assert (await api.post(f"/api/s/{sid}/drops/{y.id}/reply/{side}", json={"yes": True})).status_code == 200
    assert await drive(s, lambda: x.status == "arrived")
    url = f"/api/s/{sid}/recipient/{x.recipient_id}/receive"
    assert (await api.post(url, json={"code": "NOPE", "meals": x.meals})).status_code == 409
    assert (await api.post(url, json={"code": f"https://x.app/h/{x.token}", "meals": x.meals - 2})).json()["meals"] == x.meals - 2
    assert x.status == "delivered"


@pytest.mark.parametrize("kind", ["cancel", "breakdown", "shelter", "traffic", "cold", "probe"])
async def test_every_break_button_ends_safely(api, kind):
    sid, s = await begin(api)
    stage = "to_dropoff" if kind in ("cold", "probe", "breakdown") else "to_pickup"
    assert await drive(s, lambda: any(x.status == stage for x in s.w.drops.values()))
    assert (await api.post(f"/api/s/{sid}/break", json={"kind": kind})).status_code == 200
    assert await drive(s, lambda: s.w.donations["FR-1001"].status == "closed")
    got = sum(x.received_meals or 0 for x in s.w.drops.values())
    lost = sum(d.meals for d in s.w.disposals)
    assert got + lost == 500 and (lost > 0) == (kind == "cold")


async def test_a_jam_can_be_placed_anywhere_on_the_map(api):
    sid, s = await begin(api)
    assert await drive(s, lambda: any(x.status == "to_dropoff" for x in s.w.drops.values()))
    x = next(x for x in s.w.drops.values() if x.status == "to_dropoff")
    before, r = x.eta, s.w.recipients[x.recipient_id]
    assert (await api.post(f"/api/s/{sid}/break", json={"kind": "traffic", "lat": r.lat, "lng": r.lng})).status_code == 200
    assert x.eta > before and s.w.jam.lat == r.lat
    assert (await api.post(f"/api/s/{sid}/break", json={"kind": "traffic", "lat": 0, "lng": 0})).status_code == 422
    assert await drive(s, lambda: s.w.donations["FR-1001"].status == "closed")


async def test_break_before_start_explains_itself(api):
    sid = (await api.post("/api/sessions")).json()["id"]
    r = await api.post(f"/api/s/{sid}/break", json={"kind": "cancel"})
    assert r.status_code == 409 and r.json()["detail"]


async def test_unsafe_donation_goes_to_waste_recovery_not_people(api):
    sid, s = await begin(api)
    r = await api.post(f"/api/s/{sid}/donations", json={"donor_id": "canteen", "item": "Sambar rice", "meals": 80, "veg": True, "allergens": [],
                       "prepared_at": 780, "storage": "hot", "temp_c": 41, "unserved": True, "packed": True, "away_from_waste": True})
    d = r.json()
    assert d["status"] == "blocked"
    assert await drive(s, lambda: any(x.donation_id == d["id"] for x in s.w.disposals))
    assert not any(x.donation_id == d["id"] for x in s.w.drops.values())
    assert (await api.post(f"/api/s/{sid}/donations/{d['id']}/sign", json={"name": "A"})).status_code == 409


async def test_sensor_needs_its_key(api, monkeypatch):
    sid, s = await begin(api)
    body = {"session": sid, "volunteer": "ravi", "temp_c": 65}
    assert (await api.post("/api/sensor", json=body)).status_code == 401
    monkeypatch.setenv("SENSOR_KEY", "k1")
    assert (await api.post("/api/sensor", json=body, headers={"X-Device-Key": "no"})).status_code == 401
    assert (await api.post("/api/sensor", json=body, headers={"X-Device-Key": "k1"})).json()["used"] is False


async def test_session_survives_a_restart(api):
    sid, s = await begin(api)
    await drive(s, lambda: any(x.status == "to_dropoff" for x in s.w.drops.values()))
    s.touch()
    await s.save()
    api.sessions.live.clear()
    again = (await api.get(f"/api/s/{sid}")).json()
    assert again["clock"] == s.w.clock and len(again["drops"]) == len(s.w.drops)
    assert (await api.get("/api/s/unknown")).status_code == 404


async def test_live_loop_runs_the_agent_and_sends_updates(api):
    sid, s = await begin(api)
    q = asyncio.Queue(maxsize=50)
    s.viewers.add(q)
    s.ensure_loop()
    for _ in range(40):
        await asyncio.sleep(.1)
        if s.w.runs and s.w.runs[0].status == "done":
            break
    s.viewers.clear()
    assert s.w.runs[0].steps
    kinds = {q.get_nowait().split("\n")[0] for _ in range(q.qsize())}
    assert "event: state" in kinds


async def test_standby_lines_up_enough_vehicles(api):
    sid, s = await begin(api)
    r = (await api.post(f"/api/s/{sid}/standby/e1")).json()
    assert r["space"] >= 150 and r["volunteers"]
    assert "forecast" in (await api.get("/api/insights")).json()


async def test_intake_reads_a_sentence(api):
    sid, _ = await begin(api)
    r = (await api.post(f"/api/s/{sid}/intake", json={"text": "150 servings of vegetable pulao, cooked at 1 pm", "language": "kn-IN"})).json()
    assert r["draft"]["meals"] == 150 and r["draft"]["prepared_at"] == 780 and r["question"] == "ಅದನ್ನು ಬಿಸಿಯಾಗಿ ಇಟ್ಟಿದ್ದೀರಾ, ಫ್ರಿಜ್‌ನಲ್ಲೋ, ಅಥವಾ ಹೊರಗೋ?"
    r = (await api.post(f"/api/s/{sid}/intake", json={"text": "hot", "language": "kn-IN", "draft": r["draft"], "asking": r["asking"]})).json()
    assert r["draft"]["prepared_at"] == 780 and r["draft"]["storage"] == "hot" and r["asking"] == "temp_c"
