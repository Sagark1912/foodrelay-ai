"""Runs the same cases through the backup rules and, when a key is set, through Adaption. Saves what really happened.

    python backend/scripts/evaluate.py            rules only
    python backend/scripts/evaluate.py --adaption rules and Adaption (about 60 requests)
"""
import argparse
import asyncio
import json
import os
import random
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_dataset import ROOT, fresh, upset  # noqa: E402
from run import read_windows  # noqa: E402
from foodrelay import extract  # noqa: E402
from foodrelay.agent import Agent  # noqa: E402
from foodrelay.ailog import AiLog  # noqa: E402
from foodrelay.llm import Brain, from_env  # noqa: E402

GAP = 2.6  # seconds between AI requests: the free plan allows 25 a minute


class Paced(Brain):
    """Waits its turn, and never lets a failed request pass as a rules answer unnoticed."""
    async def chat(self, *a, **k):
        if self.models:
            await asyncio.sleep(max(0, getattr(self, "at", 0) + GAP - time.time()))
            self.at = time.time()
        return await super().chat(*a, **k)


def clock(value):
    return int(value[:2]) * 60 + int(value[3:]) if isinstance(value, str) and ":" in value else value


SAME = {"veg": "vegetable", "chitranna": "lemon rice", "uppittu": "upma"}


def same(field, got, want) -> bool:
    """Dish names may be worded differently: "Chicken biryani" is a biryani, "Sambar rice" is rice and sambar."""
    if field == "item" and got:
        words = lambda s: {w for part in str(s).lower().replace("(", " ").replace(")", " ").split() for w in SAME.get(part, part).split()} - {"and", "with"}  # noqa: E731
        return words(want) <= words(got)
    return sorted(got) == sorted(want) if isinstance(got, list) else got == want


async def read(case: dict, brain: Brain) -> dict:
    a = await extract.extract(brain, case["text"], case["language"], {}, "", 1080)
    got, want = a["draft"], {k: clock(v) for k, v in case["expected"].items()}
    right = sum(k in got and same(k, got[k], v) for k, v in want.items())
    wrong = [k for k, v in want.items() if k in got and not same(k, got[k], v)]
    return {"id": case["id"], "right": right, "wanted": len(want), "wrong": wrong, "extra": sorted(set(got) - set(want)), "by": a["by"]}


async def rescue(case: dict, brain: Brain) -> dict:
    """Plays a whole rescue on the clock. Trouble starts after the first plan."""
    rng, r = random.Random(case["seed"]), fresh()
    agent, todo, broke, bad = Agent(r, brain), list(case["breaks"]), 0, 0
    for i in range(240):
        if r.w.triggers:
            t, r.w.triggers = r.w.triggers, []
            await agent.handle(t)
        if todo and i >= 6 and i % 14 == 6 and upset(r, todo[0], rng):
            todo.pop(0)
            broke += 1
        r.step(.5)
    w = r.w
    for x in w.drops.values():
        bad += x.status == "delivered" and x.delivered_at > w.donations[x.donation_id].deadline
    for s in w.recipients.values():
        bad += sum(x.meals for x in w.drops.values() if x.recipient_id == s.id and x.status == "delivered") > max(s.capacity, s.received)
    got = sum(x.received_meals or 0 for x in w.drops.values())
    thrown, runs = sum(d.meals for d in w.disposals), w.runs
    steps = [s for run in runs for s in run.steps if s.by == "model"]
    return {"id": case["id"], "breaks": broke, "delivered": got, "wasted": thrown, "lost": 500 - got - thrown, "violations": bad,
            "runs": len(runs), "by_ai": sum(x.by in ("model", "both") for x in runs), "refused_steps": sum(not s.ok for s in steps), "ai_steps": len(steps)}


async def method(cases: list[dict], make) -> dict:
    log, brain = AiLog(), None
    brain = make(log)
    reads = [await read(c, brain) for c in cases if c["kind"] == "donation"]
    trips = [await rescue(c, brain) for c in cases if c["kind"] == "rescue"]
    s, fresh_ones = log.summary(), [x for x in reads if x["id"].startswith("fresh")]
    return {"donations": reads, "rescues": trips, "summary": {
        "fields_right": sum(x["right"] for x in reads), "fields_total": sum(x["wanted"] for x in reads), "fields_wrong": sum(len(x["wrong"]) for x in reads),
        "fresh_right": sum(x["right"] for x in fresh_ones), "fresh_total": sum(x["wanted"] for x in fresh_ones),
        "fields_not_said": sum(len(x["extra"]) for x in reads), "rescues": len(trips), "meals_delivered": sum(x["delivered"] for x in trips), "meals_total": 500 * len(trips),
        "meals_lost": sum(x["lost"] for x in trips), "violations": sum(x["violations"] for x in trips), "decisions": sum(x["runs"] for x in trips), "decided_by_ai": sum(x["by_ai"] for x in trips),
        "ai_steps": sum(x["ai_steps"] for x in trips), "refused_steps": sum(x["refused_steps"] for x in trips), "requests": s["requests"], "failed_requests": s["failed"],
        "median_ms": s["median_ms"], "tokens": (s["tokens_in"] or 0) + (s["tokens_out"] or 0) or None, "model": s["last_model"]}}


def report(result: dict) -> str:
    names = {"rules": "Backup rules", "adaption": "Adaption"}
    rows = [("Donation fields read correctly", lambda s: f"{s['fields_right']} of {s['fields_total']}"), ("Of those, in messages never used to correct the app", lambda s: f"{s['fresh_right']} of {s['fresh_total']}"), ("Fields read wrongly", lambda s: s["fields_wrong"]),
            ("Fields filled that weren't in the expected answer", lambda s: s["fields_not_said"]), ("Meals delivered", lambda s: f"{s['meals_delivered']} of {s['meals_total']}"),
            ("Meals unaccounted for", lambda s: s["meals_lost"]), ("Late or overfilled deliveries", lambda s: s["violations"]),
            ("Decisions made by the AI", lambda s: f"{s['decided_by_ai']} of {s['decisions']}"), ("AI steps refused by the rules", lambda s: f"{s['refused_steps']} of {s['ai_steps']}"),
            ("Failed requests", lambda s: f"{s['failed_requests']} of {s['requests']}"), ("Median response time", lambda s: f"{s['median_ms']} ms" if s["median_ms"] else "none")]
    have = [k for k in names if k in result["methods"]]
    text = ["# Evaluation", "", f"Run {result['at'][:16].replace('T', ' ')} UTC on {result['cases']} synthetic cases: 20 donor messages in English, Hindi and Kannada, and 12 full rescues of 500 meals. Things went wrong in 11 of the rescues.", "",
            "| Measure | " + " | ".join(names[k] for k in have) + " |", "|---|" + "---|" * len(have)]
    text += [f"| {label} | " + " | ".join(str(f(result["methods"][k]["summary"])) for k in have) + " |" for label, f in rows]
    if "adaption" not in have:
        text += ["", "**Adaption has not been evaluated yet**, because no API key was set. Run `python backend/scripts/evaluate.py --adaption` once it is, and this file will gain its column."]
    else:
        text += ["", f"Adaption model: `{result['methods']['adaption']['summary']['model']}`. If a request failed, the backup rules finished that decision, and it isn't counted as made by the AI."]
    text += ["", "## How to read this", "", "- The first Adaption run is kept in `first_run.json`. It led to three corrections: the app now rejects \"no allergens\" unless the donor said so, the instructions define meals and cooking time more exactly, and dish names worded differently count as right for both methods. The first 12 messages were used for that, so the 8 newer ones are the fairer test.", "- The cases are invented, and small in number. They show whether the system behaves, not how it would do in a real city.",
             "- The rules check every plan from either method, so safety limits hold for both. The AI's value is in reading messy sentences and weighing plans.",
             "- Travel times are estimates here, so results repeat without a road service.", "- No dataset-adapted model has been evaluated.", "", "Every single result is in `results.json`.", ""]
    return "\n".join(text)


async def main():
    p = argparse.ArgumentParser()
    p.add_argument("--adaption", action="store_true")
    a = p.parse_args()
    cases = [json.loads(x) for x in (ROOT / "evaluation/cases.jsonl").read_text("utf8").splitlines()]
    methods = {"rules": await method(cases, lambda log: Brain([], log=log))}
    if a.adaption:
        read_windows()
        if not os.getenv("ADAPTION_API_KEY"):
            sys.exit("ADAPTION_API_KEY is not set.")
        methods["adaption"] = await method(cases, lambda log: Paced(from_env({k: v for k, v in os.environ.items() if k.startswith("ADAPTION")}), log=log))
    result = {"at": datetime.now(timezone.utc).isoformat(), "cases": len(cases), "methods": methods}
    result["summary"] = {"at": result["at"], "cases": len(cases), **{k: v["summary"] for k, v in methods.items()}}
    (ROOT / "evaluation/results.json").write_text(json.dumps(result, indent=1, ensure_ascii=False), "utf8")
    (ROOT / "evaluation/REPORT.md").write_text(report(result), "utf8")
    print(json.dumps({k: v["summary"] for k, v in methods.items()}, indent=1))


if __name__ == "__main__":
    asyncio.run(main())
