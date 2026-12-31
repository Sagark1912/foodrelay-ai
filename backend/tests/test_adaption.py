"""Adaption is tested against a stand-in server that speaks its documented Responses format. No real request is made here."""
import json

import httpx
import pytest

from foodrelay import extract
from foodrelay.adaption import Adaption, to_input
from foodrelay.agent import Agent
from foodrelay.ailog import AiLog
from foodrelay.llm import Brain, Model, NoModel, from_env

from test_agent import approved, take


def answer(*items, status="completed", **extra):
    return {"id": "resp_1", "object": "response", "created_at": 1, "status": status, "model": "qwen4-35b-a3b", "output": list(items), "store": False,
            "usage": {"input_tokens": 120, "output_tokens": 30, "total_tokens": 150}, **extra}


def call(name, args, id="call_1"):
    return {"type": "function_call", "id": f"fc_{id}", "call_id": id, "name": name, "arguments": json.dumps(args), "status": "completed"}


def connect(handler, **env):
    """A Brain whose only model is Adaption, answered by `handler(body)`."""
    seen = []

    def server(request: httpx.Request):
        if request.url.path == "/api/v1/models":
            return httpx.Response(200, json={"object": "list", "data": [{"id": i, "created": 1, "object": "model", "owned_by": "x"} for i in ("other", "glm-5.2", "qwen4-35b-a3b")]})
        assert request.url.path == "/api/v1/responses" and request.headers["authorization"] == "Bearer test-key"
        body = json.loads(request.content)
        seen.append(body)
        r = handler(body)
        return r if isinstance(r, httpx.Response) else httpx.Response(200, json=r)
    a = Adaption({"ADAPTION_API_KEY": "test-key", "ADAPTION_MAX_RETRIES": "0", **env}, httpx.AsyncClient(transport=httpx.MockTransport(server)))
    brain = Brain([Model("adaption", "", "test-key", "adaption")], adaption=a, log=AiLog())
    return brain, seen


async def test_adaption_plans_a_whole_rescue_with_tools():
    def think(body):
        last = body["input"][-1]
        if last.get("type") != "function_call_output":
            return answer({"type": "reasoning", "id": "rs_1", "summary": []}, call("allocate_food", {"lot_id": lot}))
        best = json.loads(last["output"])["options"][0]
        return answer(call("assign_volunteer", {"plan_id": best["plan_id"], "reason": "This is the safest choice."}, "call_2"))
    r = approved()
    lot = next(iter(r.w.lots))
    brain, seen = connect(think)
    run = await Agent(r, brain).handle(take(r))
    assert (run.by, run.provider, run.model) == ("model", "adaption", "qwen4-35b-a3b") and sum(x.meals for x in r.w.drops.values()) == 500
    assert seen[0]["model"] == "qwen4-35b-a3b" and seen[0]["instructions"].startswith("You are FoodRelay")
    assert {"type", "name", "parameters"} <= seen[0]["tools"][0].keys()
    assert [i.get("type") for i in seen[1]["input"]] == [None, "reasoning", "function_call", "function_call_output"]
    s = brain.log.summary()
    assert (s["ok"], s["failed"], s["by_purpose"]["plan"], s["tokens_in"]) == (2, 0, 2, 240)


async def test_adaption_reads_a_donation_and_cannot_add_a_temperature():
    brain, seen = connect(lambda b: answer(call("extract_donation", {"item": "Vegetable pulao", "meals": 150, "temp_c": 72})))
    a = await extract.extract(brain, "We have one fifty plates of pulao left", "en", {}, "", 840)
    assert a["draft"]["meals"] == 150 and "temp_c" not in a["draft"] and (a["by"], a["provider"]) == ("model", "adaption")
    assert seen[0]["tool_choice"] == {"type": "function", "name": "extract_donation"}
    assert brain.log.summary()["by_purpose"]["donation"] == 1


@pytest.mark.parametrize("said,kept", [("There is food, please come fast", False), ("No nuts, no milk, nothing like that", True), ("ಯಾವ ಅಲರ್ಜಿ ಪದಾರ್ಥವೂ ಇಲ್ಲ", True)])
async def test_adaption_cannot_turn_silence_into_no_allergens(said, kept):
    """A live run did exactly this. It could make somebody ill."""
    brain, _ = connect(lambda b: answer(call("extract_donation", {"allergens": []})))
    a = await extract.extract(brain, said, "en", {}, "", 840)
    assert ("allergens" in a["draft"]) is kept and ("allergens" in a["missing"]) is not kept


async def test_the_time_food_went_in_the_fridge_is_not_the_cooking_time():
    brain, _ = connect(lambda b: answer(call("extract_donation", {"item": "food", "meals": 55, "storage": "chilled"})))
    a = await extract.extract(brain, "Our curry for 55 is in the fridge, we put it there at 3 pm", "en", {}, "", 1080)
    assert "prepared_at" in a["missing"] and "item" in a["missing"] and a["draft"]["meals"] == 55


@pytest.mark.parametrize("reply,error", [
    (httpx.Response(429, json={"error": {"message": "slow down"}}, headers={"retry-after": "7"}), "HTTP 429"),
    (httpx.Response(401, json={}), "HTTP 401"), (httpx.Response(500, json={}), "HTTP 500"),
    (answer(status="incomplete", incomplete_details={"reason": "max_output_tokens"}), "incomplete max_output_tokens"), (answer(), "empty answer")])
async def test_when_adaption_fails_the_rules_finish_and_nothing_else_is_asked(reply, error):
    r = approved()
    brain, _ = connect(lambda b: reply)
    run = await Agent(r, brain).handle(take(r))
    assert run.by == "rules" and not run.provider and sum(x.meals for x in r.w.drops.values()) == 500
    assert brain.log.recent()[0]["error"] == error and not brain.available
    with pytest.raises(NoModel):
        await brain.chat([{"role": "user", "content": "hi"}], [])


async def test_a_timeout_is_recorded():
    def slow(_):
        raise httpx.ReadTimeout("late")
    brain, _ = connect(slow)
    with pytest.raises(NoModel):
        await brain.chat([{"role": "user", "content": "hi"}], [])
    assert brain.log.recent()[0]["error"] == "APITimeoutError"


async def test_broken_arguments_do_not_break_the_rescue():
    r = approved()
    brain, _ = connect(lambda b: answer({**call("assign_volunteer", {}), "arguments": "{not json"}))
    run = await Agent(r, brain).handle(take(r))
    assert run.status == "done" and sum(x.meals for x in r.w.drops.values()) == 500


async def test_the_daily_limit_stops_spending():
    brain, seen = connect(lambda b: answer(call("x", {})))
    brain.daily = 1
    await brain.chat([{"role": "user", "content": "hi"}], [])
    with pytest.raises(NoModel):
        await brain.chat([{"role": "user", "content": "hi"}], [])
    assert len(seen) == 1


async def test_a_line_break_pasted_with_the_key_is_ignored():
    brain, seen = connect(lambda b: answer(call("x", {})), ADAPTION_API_KEY="test-key\r\n")
    await brain.chat([{"role": "user", "content": "hi"}], [])
    assert len(seen) == 1


async def test_a_stack_replaces_the_model():
    brain, seen = connect(lambda b: answer(call("x", {})), ADAPTION_STACK_ID="foodrelay")
    await brain.chat([{"role": "user", "content": "hi"}], [])
    assert seen[0]["model"] == "stack/foodrelay"


def test_no_other_company_answers_for_adaption():
    both = {"ADAPTION_API_KEY": "a", "GROQ_API_KEY": "g"}
    assert [m.provider for m in from_env(both)] == ["adaption"]
    assert [m.provider for m in from_env({**both, "OTHER_AI_FALLBACK": "1"})][:2] == ["adaption", "groq"]


def test_messages_become_responses_input():
    rules, items = to_input([{"role": "system", "content": "be kind"}, {"role": "user", "content": "go"},
                             {"role": "assistant", "content": "", "tool_calls": [{"id": "c1", "type": "function", "function": {"name": "f", "arguments": "{}"}}]},
                             {"role": "tool", "tool_call_id": "c1", "content": "ok"}])
    assert rules == "be kind" and items[1]["type"] == "function_call" and items[2] == {"type": "function_call_output", "call_id": "c1", "output": "ok"}


def test_the_log_never_holds_words_or_keys():
    columns = {r[1] for r in AiLog().db.execute("pragma table_info(ai_requests)")}
    assert not columns & {"prompt", "input", "output", "answer", "key"}
