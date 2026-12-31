"""Save road routes between the sample places, one request a second, so the demo needs no routing server."""
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from foodrelay import routing, seed  # noqa: E402


async def main() -> None:
    at = lambda rows: [(r.lat, r.lng) for r in rows]  # noqa: E731
    donors, shelters, people = at(seed.DONORS), at(seed.RECIPIENTS), at(seed.VOLUNTEERS)
    pairs = [(a, b) for a in people for b in donors] + [(a, b) for a in donors for b in shelters]
    pairs += [(a, b) for a in shelters for b in shelters if a != b] + [(a, b) for a in shelters for b in donors]
    router = routing.Router()
    for a, b in pairs:
        if routing.key(a, b) in router.cache:
            continue
        await router.route(a, b)
        await asyncio.sleep(1)
    routing.CACHE_FILE.write_text(json.dumps(router.cache, separators=(",", ":")), "utf8")
    print(f"{len(router.cache)} of {len(pairs)} routes saved")
    if len(router.cache) < len(pairs):
        sys.exit("Some routes are missing. Check the connection and run this again; saved routes are kept.")


asyncio.run(main())
