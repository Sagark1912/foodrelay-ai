"""Adaption is FoodRelay's AI: it reads donations, picks rescue plans and replans, through the Responses API.

Uses the official SDK (`adaption`). The rest of the app speaks the common chat format, so this file turns
those messages into Responses API input items and the answer back again.
"""
from __future__ import annotations

import os
from typing import Any, Optional

import httpx
from adaption import AsyncAdaption

from .net import client as http_client

# Tried in this order when ADAPTION_MODEL is empty. Only ids that the account's model list returns are used.
PREFERRED = ("qwen4-35b-a3b", "glm-5.3-flash", "gemma-4-31b-it", "glm-5.2")
ROOM_TO_THINK = 1500  # some models reason before they answer, and that counts as output


class BadReply(Exception):
    """Adaption answered, but not with something usable."""


def to_input(messages: list[dict]) -> tuple[str, list[dict]]:
    rules, items = [], []
    for m in messages:
        if m["role"] == "system":
            rules.append(m["content"])
        elif m["role"] == "tool":
            items.append({"type": "function_call_output", "call_id": m["tool_call_id"], "output": m["content"]})
        elif m.get("items"):  # Adaption's own earlier output, sent back as it came
            items += m["items"]
        else:
            if m.get("content"):
                items.append({"role": m["role"], "content": m["content"]})
            items += [{"type": "function_call", "call_id": c["id"], "name": c["function"]["name"], "arguments": c["function"]["arguments"]}
                      for c in m.get("tool_calls", [])]
    return "\n\n".join(rules), items


def to_tools(tools: list[dict]) -> list[dict]:
    return [{"type": "function", **t["function"]} for t in tools]


def from_response(r: Any) -> dict:
    """The answer in chat form. Raises BadReply for a failed, cut-off or empty answer."""
    if r.status not in ("completed", None):
        why = getattr(r.incomplete_details, "reason", None) or getattr(r.error, "code", None) or ""
        raise BadReply(f"{r.status} {why}".strip())
    text, calls, items = "", [], []
    for item in r.output or []:
        items.append(item.model_dump(exclude_none=True, mode="json"))
        if item.type == "function_call" and item.name and item.call_id:
            args = item.arguments if isinstance(item.arguments, str) else "{}"
            calls.append({"id": item.call_id, "type": "function", "function": {"name": item.name, "arguments": args or "{}"}})
        elif item.type == "message":
            text += "".join(getattr(p, "text", None) or "" for p in item.content or [])
    if not text and not calls:
        raise BadReply("empty answer")
    return {"role": "assistant", "content": text, "items": items, **({"tool_calls": calls} if calls else {})}


class Adaption:
    def __init__(self, env=os.environ, client: Optional[httpx.AsyncClient] = None):
        self.timeout = float(env.get("ADAPTION_TIMEOUT_SECONDS") or 30)
        self.sdk = AsyncAdaption(api_key=env["ADAPTION_API_KEY"].strip(),  # a pasted key often brings a line break
                                  timeout=self.timeout, max_retries=int(env.get("ADAPTION_MAX_RETRIES") or 2),
                                 http_client=client or http_client(self.timeout))
        self.stack = (env.get("ADAPTION_STACK_ID") or "").strip()
        self.dataset = (env.get("ADAPTION_DATASET_ID") or "").strip()
        self.wanted = (env.get("ADAPTION_MODEL") or "").strip()

    async def models(self) -> list[str]:
        return [m.id for m in (await self.sdk.models.list(type="hosted")).data]

    async def model(self) -> str:
        """The stack if there is one, else the chosen model, else the first preferred model this account really has."""
        if self.stack:
            return self.stack if self.stack.startswith("stack/") else f"stack/{self.stack}"
        if not self.wanted:
            have = await self.models()
            if not have:
                raise BadReply("no models on this account")
            self.wanted = next((p for p in PREFERRED if p in have), have[0])
        return self.wanted

    async def ask(self, messages: list[dict], tools: list[dict], tool_choice="auto", max_tokens: int = 700, temperature: float = .2):
        """One Responses API request. Returns the chat-style reply and the raw response."""
        rules, items = to_input(messages)
        choice = {"type": "function", "name": tool_choice["function"]["name"]} if isinstance(tool_choice, dict) else tool_choice
        r = await self.sdk.responses.create(model=await self.model(), instructions=rules, input=items, tools=to_tools(tools), tool_choice=choice,
                                            max_output_tokens=max_tokens + ROOM_TO_THINK, temperature=temperature)
        return from_response(r), r
