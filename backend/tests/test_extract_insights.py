import json

import httpx
import pytest

from foodrelay import extract, insights
from foodrelay.llm import Brain
from foodrelay.store import SqliteStore, SupabaseStore

from test_agent import Script


def test_rules_read_the_example_sentence():
    got = extract.by_rules("We have approximately 150 servings of vegetable pulao remaining. Can someone collect it?")
    assert got["meals"] == 150 and got["item"] == "Vegetable pulao" and got["veg"] is True
    assert "storage" not in got and "unserved" not in got and "prepared_at" not in got


@pytest.mark.parametrize("text,want", [
    ("ಸುಮಾರು ೧೫೦ ಊಟ ಪಲಾವ್ ಉಳಿದಿದೆ, ಬಿಸಿಯಾಗಿದೆ", {"meals": 150, "item": "Vegetable pulao", "storage": "hot"}),
    ("१२० लोगों का दही चावल है, फ्रिज में", {"meals": 120, "item": "Curd rice", "storage": "chilled"}),
    ("cooked at 11:30 am, kept hot at 66 degrees", {"prepared_at": 690, "storage": "hot", "temp_c": 66}),
    ("150 தட்டு வெஜ் புலாவ், மதியம் 1 மணிக்கு, சூடாக", {"meals": 150, "item": "Vegetable pulao", "prepared_at": 780, "storage": "hot"}),
    ("౧౫౦ ప్లేట్ల పులావ్, మధ్యాహ్నం 1 గంటకు, వేడిగా ఉంది", {"meals": 150, "item": "Vegetable pulao", "prepared_at": 780, "storage": "hot"}),
    ("150 പ്ലേറ്റ് പുലാവ്, ഉച്ചയ്ക്ക് 1 മണിക്ക്, ചൂടോടെ", {"meals": 150, "item": "Vegetable pulao", "prepared_at": 780, "storage": "hot"}),
    ("150 प्लेट व्हेज पुलाव, दुपारी 1 वाजता, गरम आहे", {"meals": 150, "item": "Vegetable pulao", "prepared_at": 780, "storage": "hot"}),
    ("১৫০ প্লেট ভেজ পোলাও, দুপুর 1টায়, গরম আছে", {"meals": 150, "item": "Vegetable pulao", "prepared_at": 780, "storage": "hot"}),
    ("ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆ", {"prepared_at": 660}), ("दोपहर 1 बजे", {"prepared_at": 780}), ("cooked at 1 pm", {"prepared_at": 780}),
])
def test_rules_read_three_languages(text, want):
    got = extract.by_rules(text)
    assert {k: got.get(k) for k in want} == want


@pytest.mark.parametrize("text,value", [("yes", True), ("ಹೌದು", True), ("हाँ", True), ("no", False), ("ಇಲ್ಲ", False), ("नहीं", False), ("ஆம்", True), ("అవును", True), ("അതെ", True), ("हो", True), ("হ্যাঁ", True),
    ("இல்லை", False), ("కాదు", False), ("അല്ല", False), ("नाही", False), ("না", False)])
def test_short_answers_fill_the_field_being_asked(text, value):
    assert extract.by_rules(text, "packed") == {"packed": value}


async def test_questions_continue_until_nothing_is_missing():
    brain, draft, asking = Brain([]), {}, ""
    for said in ["150 plates of vegetable pulao", "11:30 am", "kept hot", "66 degrees", "yes", "yes", "yes", "it has nuts"]:
        got = await extract.extract(brain, said, "kn-IN", draft, asking, 840)
        draft, asking = got["draft"], got["asking"]
    assert got["missing"] == [] and draft["allergens"] == ["nuts"] and draft["unserved"] is True


async def test_ai_cannot_invent_a_temperature():
    brain = Script([("extract_donation", {"item": "pulao", "meals": 150, "temp_c": 65, "storage": "hot"})])
    got = await extract.extract(brain, "we have 150 plates of pulao kept hot at the hall", "en", {}, "", 840)
    assert "temp_c" not in got["draft"] and "temp_c" in got["missing"]


def test_forecast_beats_a_plain_average_and_ranges_make_sense():
    a = insights.accuracy()
    assert a["typical_error"] < a["average_error"] and a["in_range"] > 50
    for e in insights.forecast()["events"]:
        assert 0 <= e["low"] <= e["expected"] <= e["high"] <= e["guests"]


def test_waste_advice_is_checked_on_events_it_never_saw():
    for row in insights.waste():
        assert 0 <= row["cut_percent"] < 40 and row["checked_on"] >= 3
        assert row["enough_food"] / row["checked_on"] >= .8


async def test_both_stores_return_what_was_saved(tmp_path):
    s = SqliteStore(str(tmp_path / "a.db"))
    await s.save("x", '{"a": 1}')
    await s.save("x", '{"a": 2}')
    assert json.loads(await s.load("x")) == {"a": 2} and await s.load("y") is None
    rows = {}

    def server(request):
        assert request.headers["apikey"] == "secret"
        if request.method == "POST":
            assert "merge-duplicates" in request.headers["prefer"]
            row = json.loads(request.content)
            rows[row["id"]] = row
            return httpx.Response(201)
        id = request.url.params["id"].removeprefix("eq.")
        return httpx.Response(200, json=[{"state": rows[id]["state"]}] if id in rows else [])
    b = SupabaseStore("https://x.supabase.co", "secret", httpx.AsyncClient(transport=httpx.MockTransport(server)))
    await b.save("x", '{"a": 1}')
    assert json.loads(await b.load("x")) == {"a": 1} and await b.load("y") is None
