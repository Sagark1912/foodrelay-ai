"""Start FoodRelay on this computer: python backend/run.py [--no-ai] [--port 8010]"""
import argparse
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))


def read_env(path: Path) -> None:
    if path.exists():
        for line in path.read_text("utf8").splitlines():
            name, sep, value = line.strip().partition("=")
            if sep and not name.startswith("#") and value.strip():
                os.environ.setdefault(name.strip(), value.strip().strip('"'))


def read_windows() -> None:
    """Keys saved in Windows after this window was opened would otherwise go unseen."""
    if sys.platform != "win32":
        return
    import winreg
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as saved:
        for i in range(winreg.QueryInfoKey(saved)[1]):
            name, value, _ = winreg.EnumValue(saved, i)
            if name.startswith(("ADAPTION_", "GROQ_", "GEMINI_", "SUPABASE_")) and value:
                os.environ.setdefault(name, str(value).strip())


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=int(os.getenv("PORT", "8010")))
    p.add_argument("--host", default="127.0.0.1", help="use 0.0.0.0 to open the phone pages from a phone on the same Wi-Fi")
    p.add_argument("--no-ai", action="store_true", help="run on the backup rules only")
    a = p.parse_args()
    read_env(HERE.parent / ".env")
    read_windows()
    if a.no_ai:
        for name in ("ADAPTION_API_KEY", "GROQ_API_KEY", "GEMINI_API_KEY"):
            os.environ.pop(name, None)
    import uvicorn
    uvicorn.run("foodrelay.app:app", host=a.host, port=a.port, log_level="warning")
