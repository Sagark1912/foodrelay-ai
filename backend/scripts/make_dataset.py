"""Writes the synthetic training examples and the separate evaluation cases.   python backend/scripts/make_dataset.py"""
import asyncio
import json
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from foodrelay import seed  # noqa: E402
from foodrelay.agent import Agent, snapshot  # noqa: E402
from foodrelay.llm import Brain  # noqa: E402
from foodrelay.models import AgentRun  # noqa: E402
from foodrelay.rescue import Refused, Rescue  # noqa: E402
from foodrelay.routing import Router  # noqa: E402
from foodrelay.tools import Toolbox, unplaced_lots  # noqa: E402

# (language, what the donor said, what they really said). Written by hand; every field is checked against the sentence.
TRAIN = [
    ("en", "80 plates of curd rice left, cooked at 12:30 pm, it's in the fridge", {"item": "Curd rice", "meals": 80, "prepared_at": "12:30", "storage": "chilled"}),
    ("en", "Around 200 people's worth of bisi bele bath, still hot, packed in covered steel vessels", {"item": "Bisi bele bath", "meals": 200, "storage": "hot", "packed": True}),
    ("en", "We have chicken biryani for 60 people. It was kept outside.", {"item": "Biryani", "meals": 60, "veg": False, "storage": "ambient"}),
    ("en", "120 idlis meals, vegetarian, no nuts no milk no gluten no egg no soy", {"item": "Idli", "meals": 120, "veg": True, "allergens": []}),
    ("en", "Some food is left from the function", {}),
    ("en", "45 servings of upma, it touched the plates of guests", {"item": "Upma", "meals": 45, "unserved": False}),
    ("en", "Vegetable pulao with cashews, 90 portions, 68 degrees now", {"item": "Vegetable pulao", "meals": 90, "temp_c": 68, "allergens": ["nuts"]}),
    ("en", "The boxes are right beside the dustbins", {"away_from_waste": False}),
    ("hi", "150 प्लेट पुलाव बचा है, दोपहर 1 बजे बनाया था", {"item": "Vegetable pulao", "meals": 150, "prepared_at": "13:00"}),
    ("hi", "खाना गर्म है और ढके हुए बर्तनों में है", {"storage": "hot", "packed": True}),
    ("hi", "70 लोगों का दही चावल फ्रिज में रखा है", {"item": "Curd rice", "meals": 70, "storage": "chilled"}),
    ("kn", "100 ಜನರಿಗೆ ಆಗುವಷ್ಟು ಬಿಸಿಬೇಳೆ ಬಾತ್ ಇದೆ", {"item": "Bisi bele bath", "meals": 100}),
    ("kn", "ಇಡ್ಲಿ 50 ಪ್ಲೇಟ್ ಉಳಿದಿದೆ, ಸಸ್ಯಾಹಾರ", {"item": "Idli", "meals": 50, "veg": True}),
    ("kn", "ಮೊಸರನ್ನ ಫ್ರಿಜ್‌ನಲ್ಲಿದೆ, 40 ಊಟ", {"item": "Curd rice", "meals": 40, "storage": "chilled"}),
]
TEST = [
    ("en", "90 chapatis, rice for 40 people and vegetable curry are remaining from a function in Mysuru. Prepared at 4 PM.", {"meals": 40, "prepared_at": "16:00"}),
    ("en", "We have 150 plates of veg pulao, made at 1 pm, hot, in covered boxes", {"item": "Vegetable pulao", "meals": 150, "veg": True, "prepared_at": "13:00", "storage": "hot", "packed": True}),
    ("en", "Sixty servings of sambar rice, refrigerated since noon", {"item": "Rice and sambar", "meals": 60, "storage": "chilled"}),
    ("en", "Leftover mutton curry, 35 portions, it smells fine", {"meals": 35, "veg": False}),
    ("en", "There is food, please come fast", {}),
    ("en", "Puliyogare for 110 people, contains peanuts, it is 64 degrees", {"item": "Puliyogare", "meals": 110, "temp_c": 64, "allergens": ["nuts"]}),
    ("en", "It was never served to guests and it's stored far from the garbage", {"unserved": True, "away_from_waste": True}),
    ("hi", "हमारे पास 80 लोगों की बिरयानी बची है, चिकन वाली", {"item": "Biryani", "meals": 80, "veg": False}),
    ("hi", "शाम 5 बजे बना था, अभी भी गर्म है", {"prepared_at": "17:00", "storage": "hot"}),
    ("hi", "उपमा 30 प्लेट, शाकाहारी", {"item": "Upma", "meals": 30, "veg": True}),
    ("kn", "150 ಪ್ಲೇಟ್ ವೆಜ್ ಪಲಾವ್ ಉಳಿದಿದೆ, ಮಧ್ಯಾಹ್ನ 1 ಗಂಟೆಗೆ ಮಾಡಿದ್ದು", {"item": "Vegetable pulao", "meals": 150, "veg": True, "prepared_at": "13:00"}),
    ("kn", "ಉಪ್ಪಿಟ್ಟು 25 ಜನರಿಗೆ, ಹೊರಗೆ ಇಟ್ಟಿದ್ದೇವೆ", {"item": "Upma", "meals": 25, "storage": "ambient"}),
]
# Added after the first Adaption run, and written before being tried, because the app was corrected using the cases above.
FRESH = [
    ("en", "forty five portions of lemon rice, we cooked it around 11 in the morning, sitting on the counter", {"item": "Lemon rice", "meals": 45, "prepared_at": "11:00", "storage": "ambient"}),
    ("en", "200 vadas and enough kesari bath for 75 people, all vegetarian", {"meals": 75, "veg": True}),
    ("en", "Our egg curry for 55 is in the fridge, we put it there at 3 pm", {"item": "Egg curry", "meals": 55, "storage": "chilled", "allergens": ["egg"]}),
    ("en", "Can you send a van to our hall today", {}),
    ("hi", "राजमा चावल 65 लोगों के लिए, सुबह 11 बजे पकाया, साफ़ ढके बर्तनों में", {"item": "Rajma rice", "meals": 65, "prepared_at": "11:00", "packed": True}),
    ("hi", "इसमें काजू और दूध है", {"allergens": ["nuts", "milk"]}),
    ("kn", "ಚಿತ್ರಾನ್ನ 85 ಜನರಿಗೆ, ಸಸ್ಯಾಹಾರ, ಬಿಸಿಯಾಗಿದೆ", {"item": "Chitranna", "meals": 85, "veg": True, "storage": "hot"}),
    ("kn", "ಅತಿಥಿಗಳಿಗೆ ಬಡಿಸಿಲ್ಲ, ಮುಚ್ಚಿದ ಪಾತ್ರೆಯಲ್ಲಿದೆ", {"unserved": True, "packed": True}),
]
BREAKS = ["cancel", "breakdown", "shelter", "jam", "refuse", "room"]
PLAN_TEST = [["cancel"], ["breakdown"], ["shelter"], ["jam"], ["refuse"], ["room"], ["cancel", "shelter"], ["breakdown", "cancel"],
             ["shelter", "shelter"], ["jam", "cancel"], ["cancel", "cancel", "shelter"], ["breakdown", "shelter", "jam"]]


def upset(r: Rescue, kind: str, rng: random.Random) -> bool:
    """One thing goes wrong for a delivery that is still under way."""
    live = sorted((x for x in r.w.drops.values() if x.status in ("asking", "confirmed", "to_pickup", "loading", "to_dropoff")), key=lambda x: x.id)
    if not live:
        return False
    x = rng.choice(live)
    try:
        {"cancel": lambda: r.volunteer_cancels(x.volunteer_id), "breakdown": lambda: r.breakdown(x.volunteer_id), "shelter": lambda: r.close_shelter(x.recipient_id),
         "jam": lambda: r.jam_road(x.id), "refuse": lambda: r.reply(x.id, "recipient", False), "room": lambda: r.set_capacity(x.recipient_id, 40)}[kind]()
        return True
    except Refused:
        return False


def fresh() -> Rescue:
    r = Rescue(seed.new_world("eval", "2026-12-31"), Router(online=False))
    r.add_donation(seed.wedding())
    r.sign_off("FR-1001", "Supervisor", True)
    return r


async def plan_examples(n: int) -> list[dict]:
    """Troubled rescues, with the plan the written policy picks: most need, unless time is short or the food is stranded."""
    out, k, seen = [], 0, set()
    while len(out) < n:
        k += 1
        rng, r = random.Random(1000 + k), fresh()
        agent = Agent(r, Brain([]))
        t, r.w.triggers = r.w.triggers, []
        if k > 1:
            await agent.handle(t)
            for _ in range(rng.randrange(2, 40)):
                r.step(.5)
            if not upset(r, rng.choice(BREAKS), rng) or not r.w.triggers:
                continue
            t, r.w.triggers = r.w.triggers, []
        lots = unplaced_lots(r)
        if not lots:
            continue
        lot = lots[0]
        options = (await Toolbox(r, AgentRun(id="R", at=0, trigger="")).call("allocate_food", {"lot_id": lot.id})).get("options", [])
        shape = str([(o["deliveries"], o["spare_min"]) for o in options])
        if len(options) < 2 or shape in seen:
            continue
        seen.add(shape)
        rushed = lot.place != "donor" or min(o["spare_min"] for o in options) < 20
        best = max(options, key=lambda o: (o["placed"], o["spare_min"] if rushed else o["need_score"]))
        why = f"Time matters most here, and this leaves {best['spare_min']} minutes." if rushed else f"These shelters have waited longest, and this still leaves {best['spare_min']} minutes."
        out.append({"id": f"plan-{len(out) + 1:03}", "kind": "plan", "synthetic": True, "prompt": snapshot(r, t), "context": json.dumps(options),
                    "completion": json.dumps({"plan_id": best["plan_id"], "reason": why})})
    return out


def write(path: Path, rows: list[dict]) -> None:
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), "utf8", newline="\n")
    print(path.relative_to(ROOT), len(rows))


async def main():
    reads = [{"id": f"read-{i + 1:03}", "kind": "donation", "synthetic": True, "prompt": s, "context": f"language {lang}. Include a field only if the donor said it.",
              "completion": json.dumps(want, ensure_ascii=False)} for i, (lang, s, want) in enumerate(TRAIN)]
    write(ROOT / "datasets/foodrelay_rescue_examples.jsonl", reads + await plan_examples(46))
    cases = [{"id": f"read-{i + 1:02}", "kind": "donation", "synthetic": True, "language": lang, "text": s, "expected": want} for i, (lang, s, want) in enumerate(TEST)]
    cases += [{"id": f"fresh-{i + 1:02}", "kind": "donation", "synthetic": True, "language": lang, "text": s, "expected": want} for i, (lang, s, want) in enumerate(FRESH)]
    cases += [{"id": f"rescue-{i + 1:02}", "kind": "rescue", "synthetic": True, "seed": 500 + i, "breaks": b} for i, b in enumerate(PLAN_TEST)]
    write(ROOT / "evaluation/cases.jsonl", cases)
    write(ROOT / "datasets/foodrelay_evaluation_cases.jsonl", cases)


if __name__ == "__main__":
    asyncio.run(main())
