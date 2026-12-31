"""Road routes and travel times: saved routes first, then OSRM, then a labelled estimate."""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
from typing import Iterable, Optional

import httpx

from .models import Jam, RouteLeg
from .net import client as http_client

Point = tuple[float, float]
CACHE_FILE = Path(__file__).resolve().parent.parent / "data" / "routes.json"
OSRM = os.getenv("OSRM_URL", "https://router.project-osrm.org")
HEADERS = {"User-Agent": "foodrelay-ai/1.0"}
CITY_FACTOR = 1.5   # OSRM returns free-flow times; Mysuru afternoon traffic is slower
ROAD_FACTOR = 1.35  # straight line to road distance
CITY_KMH = 20


def km(a: Point, b: Point) -> float:
    dlat, dlng = math.radians(b[0] - a[0]), math.radians(b[1] - a[1])
    h = math.sin(dlat / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dlng / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def key(a: Point, b: Point) -> str:
    return f"{a[0]:.4f},{a[1]:.4f};{b[0]:.4f},{b[1]:.4f}"


def decode(polyline: str) -> list[Point]:
    points, index, lat, lng = [], 0, 0, 0
    while index < len(polyline):
        for axis in (0, 1):
            shift = result = 0
            while True:
                b = ord(polyline[index]) - 63
                index += 1
                result |= (b & 31) << shift
                shift += 5
                if b < 32:
                    break
            delta = ~(result >> 1) if result & 1 else result >> 1
            if axis == 0:
                lat += delta
            else:
                lng += delta
        points.append((round(lat / 1e5, 5), round(lng / 1e5, 5)))
    return points


def thin(points: list[Point], limit: int = 70) -> list[Point]:
    if len(points) <= limit:
        return points
    step = (len(points) - 1) / (limit - 1)
    return [points[round(i * step)] for i in range(limit)]


def estimate(a: Point, b: Point) -> RouteLeg:
    distance = km(a, b) * ROAD_FACTOR
    return RouteLeg(points=[a, b], minutes=round(distance / CITY_KMH * 60, 2), km=round(distance, 2), source="estimate")


class Router:
    def __init__(self, cache: Optional[dict] = None, online: bool = True, client: Optional[httpx.AsyncClient] = None):
        if cache is None:
            cache = json.loads(CACHE_FILE.read_text("utf8")) if CACHE_FILE.exists() else {}
        self.cache: dict[str, dict] = cache
        self.times: dict[str, float] = {}
        self.online = online
        self.client = client or http_client(2.5, headers=HEADERS)

    def _known(self, a: Point, b: Point) -> Optional[float]:
        if km(a, b) < 0.03:
            return 0.0
        k = key(a, b)
        return self.cache[k]["minutes"] if k in self.cache else self.times.get(k)

    async def matrix(self, starts: Iterable[Point], ends: Iterable[Point]) -> dict[tuple[Point, Point], float]:
        starts, ends = list(dict.fromkeys(starts)), list(dict.fromkeys(ends))
        if starts and ends and self.online and any(self._known(a, b) is None for a in starts for b in ends):
            await self._table(starts, ends)
        out = {}
        for a in starts:
            for b in ends:
                known = self._known(a, b)
                out[a, b] = estimate(a, b).minutes if known is None else known
        return out

    async def _table(self, starts: list[Point], ends: list[Point]) -> None:
        coords = ";".join(f"{p[1]:.5f},{p[0]:.5f}" for p in starts + ends)
        params = {"sources": ";".join(map(str, range(len(starts)))),
                  "destinations": ";".join(map(str, range(len(starts), len(starts) + len(ends))))}
        try:
            r = await self.client.get(f"{OSRM}/table/v1/driving/{coords}", params=params)
            for i, row in enumerate(r.raise_for_status().json()["durations"]):
                for j, seconds in enumerate(row):
                    if seconds is not None:
                        self.times[key(starts[i], ends[j])] = round(seconds / 60 * CITY_FACTOR, 2)
        except (httpx.HTTPError, KeyError, ValueError):
            pass  # matrix() falls back to the estimate

    def quick(self, a: Point, b: Point) -> RouteLeg:
        """A route without waiting for the network: a saved road, or a labelled estimate."""
        hit = self.cache.get(key(a, b))
        if hit:
            return RouteLeg(points=[a, *map(tuple, hit["points"]), b], minutes=hit["minutes"], km=hit["km"], source="road")
        return estimate(a, b)

    async def route(self, a: Point, b: Point) -> RouteLeg:
        if km(a, b) < 0.03:
            return RouteLeg(points=[a, b], minutes=0, km=0, source="road")
        k = key(a, b)
        if k not in self.cache and self.online:
            try:
                r = await self.client.get(f"{OSRM}/route/v1/driving/{a[1]:.5f},{a[0]:.5f};{b[1]:.5f},{b[0]:.5f}",
                                          params={"overview": "full", "geometries": "polyline"})
                found = r.raise_for_status().json()["routes"][0]
                self.cache[k] = {"points": thin(decode(found["geometry"])),
                                 "minutes": round(found["duration"] / 60 * CITY_FACTOR, 2),
                                 "km": round(found["distance"] / 1000, 2)}
            except (httpx.HTTPError, KeyError, IndexError, ValueError):
                pass
        if k in self.cache:
            hit = self.cache[k]
            return RouteLeg(points=[a, *map(tuple, hit["points"]), b], minutes=hit["minutes"], km=hit["km"], source="road")
        return estimate(a, b)


def lengths(points: list[Point]) -> list[float]:
    out = [0.0]
    for a, b in zip(points, points[1:]):
        out.append(out[-1] + km(a, b))
    return out


def at_fraction(points: list[Point], fraction: float) -> Point:
    total = lengths(points)
    if total[-1] == 0 or fraction <= 0:
        return points[0]
    if fraction >= 1:
        return points[-1]
    goal = total[-1] * fraction
    for i in range(1, len(points)):
        if total[i] >= goal:
            part = (goal - total[i - 1]) / ((total[i] - total[i - 1]) or 1)
            a, b = points[i - 1], points[i]
            return a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part
    return points[-1]


def slowdown(point: Point, jam: Optional[Jam], clock: float) -> float:
    if jam and clock < jam.until and km(point, (jam.lat, jam.lng)) <= jam.radius_km:
        return jam.factor
    return 1.0


def minutes_left(points: list[Point], minutes: float, elapsed: float, jam: Optional[Jam], clock: float) -> float:
    """Remaining travel time, counting any jam on the rest of the road."""
    if minutes <= 0 or elapsed >= minutes:
        return 0.0
    if not jam or clock >= jam.until:
        return minutes - elapsed
    done, samples = elapsed / minutes, 24
    slow = sum(slowdown(at_fraction(points, done + (1 - done) * (i + .5) / samples), jam, clock) for i in range(samples)) / samples
    return (minutes - elapsed) * slow
