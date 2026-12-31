"""Talks to language models.

With ADAPTION_API_KEY set, Adaption makes every decision, and if it can't answer, the backup rules take over.
Other providers are used only without that key, or when OTHER_AI_FALLBACK=1, and are always named on screen.
"""
from __future__ import annotations

import os
import re
import time
from dataclasses import dataclass, field
from typing import Optional

import adaption as adaption_sdk
import httpx

from .adaption import Adaption, BadReply
from .ailog import AiLog
from .net import client as http_client

GROQ_MODELS = "openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-20b"


class NoModel(Exception):
    """No model can answer right now. The caller falls back to rules."""


@dataclass
class Model:
    id: str
    url: str
    key: str = field(repr=False)
    provider: str = "groq"
    tokens_left: Optional[int] = None
    tokens_reset: float = 0
    blocked_until: float = 0
    last_error: str = ""

    def ready(self, need: int, now: float) -> bool:
        if now < self.blocked_until:
            return False
        return not (self.tokens_left is not None and self.tokens_left < need and now < self.tokens_reset)


def seconds(text: Optional[str]) -> float:
    """'14m24s', '4.027s', '750ms' or '12' to seconds."""
    if not text:
        return 0
    total = 0.0
    for number, unit in re.findall(r"([\d.]+)(ms|h|m|s)?", text):
        total += float(number) * {"ms": .001, "h": 3600, "m": 60, "s": 1, "": 1}[unit]
    return total


def from_env(env=os.environ) -> list[Model]:
    models = []
    if env.get("ADAPTION_API_KEY"):
        models.append(Model(env.get("ADAPTION_STACK_ID") or env.get("ADAPTION_MODEL") or "adaption", "", env["ADAPTION_API_KEY"], "adaption"))
        if env.get("OTHER_AI_FALLBACK") != "1":
            return models
    if env.get("GROQ_API_KEY"):
        for name in env.get("GROQ_MODELS", GROQ_MODELS).split(","):
            models.append(Model(name.strip(), "https://api.groq.com/openai/v1/chat/completions", env["GROQ_API_KEY"]))
    if env.get("GEMINI_API_KEY"):
        models.append(Model(env.get("GEMINI_MODEL", "gemini-flash-latest"),
                            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
                            env["GEMINI_API_KEY"], "gemini"))
    return models


def for_provider(messages: list[dict], provider: str) -> list[dict]:
    """Gemini wants its own signature back on every tool call; other services reject that extra field."""
    out = []
    for m in messages:
        m = {k: v for k, v in m.items() if k != "items"}  # Adaption's own format
        if m.get("tool_calls"):
            calls = []
            for c in m["tool_calls"]:
                c = dict(c)
                extra = c.pop("extra_content", None)
                if provider == "gemini":  # the placeholder is for calls that another model made earlier in the run
                    c["extra_content"] = extra or {"google": {"thought_signature": "skip_thought_signature_validator"}}
                calls.append(c)
            m = {**m, "tool_calls": calls}
        out.append(m)
    return out


class Brain:
    def __init__(self, models: Optional[list[Model]] = None, client: Optional[httpx.AsyncClient] = None,
                 adaption: Optional[Adaption] = None, log: Optional[AiLog] = None):
        self.models = from_env() if models is None else models
        self.client = client or http_client(25)
        self.requests = 0
        self.log = log or AiLog()
        self.adaption = adaption or (Adaption() if any(m.provider == "adaption" for m in self.models) else None)
        self.daily = int(os.getenv("ADAPTION_DAILY_REQUESTS") or 600)

    @property
    def available(self) -> bool:
        now = time.time()
        return any(m.ready(0, now) for m in self.models)

    def status(self) -> list[dict]:
        now = time.time()
        return [{"model": m.id, "provider": m.provider, "ready": m.ready(0, now), "error": m.last_error} for m in self.models]

    async def chat(self, messages: list[dict], tools: list[dict], tool_choice="auto", max_tokens: int = 700, purpose: str = "plan") -> tuple[dict, str]:
        need = sum(len(str(m)) for m in messages) // 4 + len(str(tools)) // 5 + max_tokens // 2
        for m in self.models:
            if not m.ready(need, time.time()):
                continue
            if m.provider == "adaption":
                reply = await self._ask_adaption(m, messages, tools, tool_choice, max_tokens, purpose)
                if reply:
                    return reply, m.id
                continue
            began = time.time()
            body = {"model": m.id, "messages": for_provider(messages, m.provider), "tools": tools, "tool_choice": tool_choice, "max_tokens": max_tokens, "temperature": .2}
            if "gpt-oss" in m.id:
                body["reasoning_effort"] = "low"
            try:
                r = await self.client.post(m.url, json=body, headers={"Authorization": f"Bearer {m.key}"})
                self.requests += 1
            except httpx.HTTPError as e:
                m.blocked_until, m.last_error = time.time() + 20, type(e).__name__
                self.log.request(m.provider, m.id, purpose, False, (time.time() - began) * 1000, error=m.last_error)
                continue
            self._limits(m, r)
            if r.status_code != 200:
                m.last_error = f"HTTP {r.status_code}"
                self.log.request(m.provider, m.id, purpose, False, (time.time() - began) * 1000, error=m.last_error)
                if r.status_code == 429:
                    m.blocked_until = time.time() + (seconds(r.headers.get("retry-after")) or 30)
                elif r.status_code in (401, 403, 404):
                    m.blocked_until = time.time() + 3600  # a bad key or a retired model will not fix itself
                else:
                    m.blocked_until = time.time() + 5
                continue
            try:
                msg = r.json()["choices"][0]["message"]
            except (ValueError, KeyError, IndexError):
                m.last_error = "unreadable reply"
                continue
            m.last_error = ""
            used = r.json().get("usage") or {}
            self.log.request(m.provider, m.id, purpose, True, (time.time() - began) * 1000, used.get("prompt_tokens"), used.get("completion_tokens"), r.json().get("id", ""))
            clean = {"role": "assistant", "content": msg.get("content") or ""}
            if msg.get("tool_calls"):
                clean["tool_calls"] = [{"id": c["id"], "type": "function", "function": {
                    "name": c["function"]["name"], "arguments": c["function"]["arguments"] or "{}"},
                    **({"extra_content": c["extra_content"]} if c.get("extra_content") else {})} for c in msg["tool_calls"]]
            return clean, m.id
        raise NoModel("no model configured" if not self.models else "every model is busy or out of requests")

    async def _ask_adaption(self, m: Model, messages, tools, tool_choice, max_tokens, purpose) -> Optional[dict]:
        """One request to Adaption. None means it couldn't answer, and says why in m.last_error."""
        if self.log.count_since("adaption", 86400) >= self.daily:
            m.last_error = "daily limit reached"
            return None
        began, wait, raw = time.time(), 5.0, None
        try:
            reply, raw = await self.adaption.ask(messages, tools, tool_choice, max_tokens, 0 if purpose == "donation" else .2)
            m.id, m.last_error = raw.model or await self.adaption.model(), ""
        except adaption_sdk.APIStatusError as e:
            m.last_error = f"HTTP {e.status_code}"
            wait = (seconds(e.response.headers.get("retry-after")) or 30) if e.status_code == 429 else 600 if e.status_code in (401, 403, 404) else 5
        except adaption_sdk.APIError as e:
            m.last_error, wait = type(e).__name__, 20
        except BadReply as e:
            m.last_error = str(e)
        self.requests += 1
        use = getattr(raw, "usage", None)
        self.log.request("adaption", m.id, purpose, not m.last_error, (time.time() - began) * 1000, getattr(use, "input_tokens", None),
                         getattr(use, "output_tokens", None), getattr(raw, "id", ""), m.last_error)
        if m.last_error:
            m.blocked_until = time.time() + wait
            return None
        return reply

    def provider(self, model: str) -> str:
        return next((m.provider for m in self.models if m.id == model), "")

    @staticmethod
    def _limits(m: Model, r: httpx.Response) -> None:
        h = r.headers
        if "x-ratelimit-remaining-tokens" in h:
            m.tokens_left = int(float(h["x-ratelimit-remaining-tokens"]))
            m.tokens_reset = time.time() + seconds(h.get("x-ratelimit-reset-tokens"))
        if h.get("x-ratelimit-remaining-requests") == "0":
            m.blocked_until = time.time() + (seconds(h.get("x-ratelimit-reset-requests")) or 600)
