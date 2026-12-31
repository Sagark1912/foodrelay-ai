"""Every sentence the server can say must be one the website knows how to translate."""
import re
from pathlib import Path

import pytest

from foodrelay.agent import LANGUAGES, Agent
from foodrelay.llm import Brain

from test_agent import approved, play

WORDS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "i18n"
TIME = r"\d{1,2}:\d{2} [ap]m(?: tomorrow)?"


def lines(code):
    return dict(r.split("|", 1) for r in (WORDS / f"{code}.txt").read_text("utf8").splitlines() if "|" in r)


def finder(template):
    def gap(k):
        return r"-?[\d.,]+" if k in ("n", "k", "total", "short", "low", "high", "t") else TIME if k in ("time", "limit") else r"[A-Z]+-?\d+" if k == "id" else ".+?"
    parts = re.split(r"\{(\w+)\}", template.replace("**", ""))
    return re.compile("^" + "".join(f"({gap(p)})" if i % 2 else re.escape(p) for i, p in enumerate(parts)) + "$", re.I)


def test_every_language_file_is_complete_and_keeps_its_gaps():
    en = lines("en")
    for code in LANGUAGES:
        other = lines(code)
        assert other.keys() == en.keys(), code
        for n, s in en.items():
            assert sorted(re.findall(r"\{\w+\}", s)) == sorted(re.findall(r"\{\w+\}", other[n])) and s.count("**") == other[n].count("**"), (code, n)
            assert other[n].strip()


@pytest.mark.parametrize("seed", range(6))
async def test_everything_said_in_a_troubled_rescue_can_be_translated(seed):
    import random
    rng, r = random.Random(seed), approved()

    def breaker(i):
        moving = [x for x in r.w.drops.values() if x.status in ("asking", "confirmed", "to_pickup", "to_dropoff")]
        if not moving or rng.random() > .1:
            return
        x = rng.choice(moving)
        try:
            [lambda: r.volunteer_cancels(x.volunteer_id), lambda: r.breakdown(x.volunteer_id), lambda: r.close_shelter(x.recipient_id), lambda: r.jam_road(x.id),
             lambda: r.temperature(x.lot_id, 50 if x.status == "to_dropoff" else None), lambda: r.set_capacity(x.recipient_id, 30), lambda: r.reply(x.id, "recipient", False),
             lambda: setattr(r.w.volunteers[x.volunteer_id], "silent", True)][rng.randrange(8)]()
        except Exception as e:
            assert type(e).__name__ == "Refused"

    await play(r, Agent(r, Brain([])), 110, breaker)
    w, known = r.w, [finder(s) for s in lines("en").values()]
    said = {e.text for e in w.events} | {e.who for e in w.events} | {x.cancel_reason for x in w.drops.values()} | {s.closed_reason for s in w.recipients.values()}
    for run in w.runs:
        said |= set(run.trigger.split("\n")) | set(run.summary.split("\n")) | {run.note} | {t for s in run.steps if s.ok for t in s.say.split("\n")} | {str(s.args.get("reason", "")) for s in run.steps}
    for d in w.donations.values():
        said |= {t for c in d.report.checks for t in (c.label, c.detail)}
    unknown = [t for t in said if t and t not in ("Kavitha Rao", "DEMO-KA-1001") and not any(f.match(t) for f in known)]
    assert not unknown, unknown[:5]
