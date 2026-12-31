"""Keeps sessions between restarts: Supabase when it is configured, otherwise a local SQLite file."""
from __future__ import annotations

import json
import logging
import os
import sqlite3
import time
from pathlib import Path
from typing import Optional

import httpx

from .net import client as http_client

log = logging.getLogger("foodrelay.store")


class SqliteStore:
    name = "sqlite"

    def __init__(self, path: Optional[str] = None):
        path = path or os.getenv("FOODRELAY_DB", str(Path(__file__).resolve().parent.parent / "foodrelay.db"))
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute("create table if not exists foodrelay_sessions (id text primary key, state text not null, updated_at real not null)")

    async def save(self, id: str, state: str) -> None:
        with self.db:
            self.db.execute("insert into foodrelay_sessions values (?,?,?) on conflict(id) do update set state=excluded.state, updated_at=excluded.updated_at",
                            (id, state, time.time()))
            self.db.execute("delete from foodrelay_sessions where updated_at < ?", (time.time() - 30 * 86400,))

    async def load(self, id: str) -> Optional[str]:
        row = self.db.execute("select state from foodrelay_sessions where id=?", (id,)).fetchone()
        return row[0] if row else None


class SupabaseStore:
    name = "supabase"

    def __init__(self, url: str, key: str, client: Optional[httpx.AsyncClient] = None):
        self.url = url.rstrip("/") + "/rest/v1/foodrelay_sessions"
        self.headers = {"apikey": key, "Authorization": f"Bearer {key}"}
        self.client = client or http_client(8)

    async def save(self, id: str, state: str) -> None:
        r = await self.client.post(self.url, headers={**self.headers, "Prefer": "resolution=merge-duplicates"},
                                   json={"id": id, "state": json.loads(state)})
        r.raise_for_status()

    async def load(self, id: str) -> Optional[str]:
        r = await self.client.get(self.url, headers=self.headers, params={"id": f"eq.{id}", "select": "state"})
        rows = r.raise_for_status().json()
        return json.dumps(rows[0]["state"]) if rows else None


def from_env(env=os.environ):
    url, key = env.get("SUPABASE_URL"), env.get("SUPABASE_SERVICE_KEY")
    return SupabaseStore(url, key) if url and key else SqliteStore()
