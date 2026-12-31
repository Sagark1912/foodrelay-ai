"""A record of every AI request and every human decision on a plan.

Keeps what was asked for, how long it took and what it cost. Never keeps prompts, answers, names or keys.
"""
from __future__ import annotations

import json
import os
import sqlite3
import time
from pathlib import Path
from typing import Optional

PURPOSES = ("donation", "plan", "replan", "check")


class AiLog:
    def __init__(self, path: Optional[str] = None):
        self.db = sqlite3.connect(path or ":memory:", check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("""create table if not exists ai_requests (id integer primary key, at real not null, provider text not null, model text not null,
            purpose text not null, ok integer not null, ms integer not null, tokens_in integer, tokens_out integer, response_id text, error text)""")
        self.db.execute("create index if not exists ai_requests_at on ai_requests (provider, at)")
        self.db.execute("""create table if not exists ai_feedback (id integer primary key, at real not null, override integer not null,
            example text not null, reviewed integer not null default 0)""")

    def request(self, provider: str, model: str, purpose: str, ok: bool, ms: float, tokens_in=None, tokens_out=None, response_id="", error="") -> None:
        with self.db:
            self.db.execute("insert into ai_requests (at,provider,model,purpose,ok,ms,tokens_in,tokens_out,response_id,error) values (?,?,?,?,?,?,?,?,?,?)",
                            (time.time(), provider, model, purpose, int(ok), round(ms), tokens_in, tokens_out, (response_id or "")[-12:], error[:80]))

    def feedback(self, override: bool, example: dict) -> None:
        with self.db:
            self.db.execute("insert into ai_feedback (at,override,example) values (?,?,?)", (time.time(), int(override), json.dumps(example, ensure_ascii=False)))

    def count_since(self, provider: str, seconds: float) -> int:
        return self.db.execute("select count(*) from ai_requests where provider=? and at>?", (provider, time.time() - seconds)).fetchone()[0]

    def summary(self, provider: str = "adaption") -> dict:
        q = lambda sql, *a: self.db.execute(sql, a).fetchone()  # noqa: E731
        t = q("select count(*) n, coalesce(sum(ok),0) ok, sum(tokens_in) tin, sum(tokens_out) tout from ai_requests where provider=?", provider)
        speed = [r[0] for r in self.db.execute("select ms from ai_requests where provider=? and ok=1 order by ms", (provider,))]
        last = q("select at, model from ai_requests where provider=? and ok=1 order by at desc limit 1", provider)
        by = {p: q("select count(*) from ai_requests where provider=? and purpose=? and ok=1", provider, p)[0] for p in PURPOSES}
        f = q("select count(*) n, coalesce(sum(override),0) o from ai_feedback")
        return {"requests": t["n"], "ok": t["ok"], "failed": t["n"] - t["ok"], "tokens_in": t["tin"], "tokens_out": t["tout"],
                "median_ms": speed[len(speed) // 2] if speed else None, "last_ok": last["at"] if last else None, "last_model": last["model"] if last else None,
                "by_purpose": by, "decisions": f["n"], "overrides": f["o"]}

    def recent(self, n: int = 25) -> list[dict]:
        """The latest requests to any provider, so nothing else can pass for Adaption."""
        return [dict(r) for r in self.db.execute("select id,at,provider,model,purpose,ok,ms,tokens_in,tokens_out,response_id,error from ai_requests order by id desc limit ?", (n,))]


def from_env(env=os.environ) -> AiLog:
    return AiLog(env.get("FOODRELAY_DB") or str(Path(__file__).resolve().parent.parent / "foodrelay.db"))
