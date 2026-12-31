"""Reads the last saved evaluation, so the website can show it."""
import json
from pathlib import Path

RESULTS = Path(__file__).resolve().parents[2] / "evaluation" / "results.json"


def saved() -> dict:
    try:
        return json.loads(RESULTS.read_text("utf8"))["summary"]
    except (OSError, ValueError, KeyError):
        return {}
