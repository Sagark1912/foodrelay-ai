"""Checks the Adaption key with real requests: lists models, asks one question, uses one tool.   python backend/scripts/adaption_check.py"""
import asyncio
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from run import read_env, read_windows  # noqa: E402
from foodrelay.adaption import Adaption  # noqa: E402


async def main():
    read_env(Path(__file__).resolve().parents[2] / ".env")
    read_windows()
    if not os.getenv("ADAPTION_API_KEY"):
        sys.exit("ADAPTION_API_KEY is not set. Create a key at adaptionlabs.ai/app/settings?tab=api_keys, save it, then open a new window and run this again.")
    a = Adaption()
    try:
        print("Models on this account:", ", ".join(await a.models()))
        print("FoodRelay will use:", await a.model())
        tool = {"type": "function", "function": {"name": "extract_donation", "description": "Record only what the donor said.", "parameters": {
            "type": "object", "properties": {"item": {"type": "string"}, "meals": {"type": "integer"}}, "required": []}}}
        began = time.time()
        reply, raw = await a.ask([{"role": "system", "content": "Call extract_donation."}, {"role": "user", "content": "80 plates of curd rice are left"}], [tool],
                                 {"type": "function", "function": {"name": "extract_donation"}}, 200)
        print("Tool call:", reply["tool_calls"][0]["function"], f"in {time.time() - began:.1f} s, response {raw.id}, tokens {getattr(raw.usage, 'total_tokens', '?')}")
        print("Adaption works.")
    except Exception as e:
        sys.exit(f"Adaption did not work: {type(e).__name__}: {str(e)[:300]}")


if __name__ == "__main__":
    asyncio.run(main())
