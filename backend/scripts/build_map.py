"""Turn an OpenStreetMap extract of Mysuru into the small road and lake file the map draws."""
import json
import sys
from pathlib import Path

RANK = {"trunk": 1, "primary": 1, "secondary": 2, "tertiary": 3}


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    (y1, x1), (y2, x2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    norm = (dx * dx + dy * dy) ** .5
    far, index = 0, 0
    for i in range(1, len(pts) - 1):
        y, x = pts[i]
        d = abs(dy * (x - x1) - dx * (y - y1)) / norm if norm else ((x - x1) ** 2 + (y - y1) ** 2) ** .5
        if d > far:
            far, index = d, i
    if far <= tol:
        return [pts[0], pts[-1]]
    return simplify(pts[:index + 1], tol)[:-1] + simplify(pts[index:], tol)


source, target = Path(sys.argv[1]), Path(sys.argv[2])
roads, water, parks = {1: [], 2: [], 3: []}, [], []
for e in json.loads(source.read_text("utf8"))["elements"]:
    tags, pts = e.get("tags", {}), [(round(p["lat"], 5), round(p["lon"], 5)) for p in e.get("geometry", [])]
    if len(pts) < 2:
        continue
    if tags.get("highway") in RANK:
        roads[RANK[tags["highway"]]].append(simplify(pts, 0.00006))
    elif max(p[0] for p in pts) - min(p[0] for p in pts) > 0.0012:
        ring = pts[:-1] if pts[0] == pts[-1] else pts
        half = len(ring) // 2
        (water if tags.get("natural") == "water" else parks).append(
            simplify(ring[:half + 1], 0.00008)[:-1] + simplify(ring[half:], 0.00008))
target.write_text(json.dumps({"roads": roads, "water": water, "parks": parks}, separators=(",", ":")), "utf8")
print({k: len(v) for k, v in roads.items()}, len(water), len(parks), target.stat().st_size // 1024, "KB")
