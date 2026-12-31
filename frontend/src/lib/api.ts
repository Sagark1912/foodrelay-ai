import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { State, Tick } from "./types";

export const API = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function call<T = { ok: boolean }>(path: string, body?: unknown, method?: "GET" | "POST"): Promise<T> {
  let r: Response;
  try {
    r = await fetch(API + path, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: body instanceof FormData || body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }
  if (!r.ok) {
    const detail = await r.json().then((d) => d.detail).catch(() => null);
    throw new ApiError(typeof detail === "string" ? detail : "That didn't work. Check what you entered and try again.", r.status);
  }
  return r.json();
}

export interface Rescue {
  sid: string;
  state: State | null;
  gone: boolean;
  offline: boolean;
  notice: string;
  say: (text: string) => void;
  act: (path: string, body?: unknown) => Promise<boolean>;
}

export const RescueContext = createContext<Rescue | null>(null);
export function useRescue(): Rescue & { state: State } {
  return useContext(RescueContext) as Rescue & { state: State };
}

/** One live connection per rescue. The server sends full states on change and light position updates in between. */
export function useLive(sid: string): Rescue {
  const [state, setState] = useState<State | null>(null);
  const [gone, setGone] = useState(false);
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState("");
  const timer = useRef(0);

  useEffect(() => {
    let closed = false;
    let source: EventSource | undefined;
    setState(null);
    call<State>(`/api/s/${sid}`)
      .then((s) => {
        if (closed) return;
        setState(s);
        source = new EventSource(`${API}/api/s/${sid}/live`);
        source.onopen = () => setOffline(false);
        source.onerror = () => setOffline(true);
        source.addEventListener("state", (e) => setState(JSON.parse((e as MessageEvent).data)));
        source.addEventListener("tick", (e) => {
          const t: Tick = JSON.parse((e as MessageEvent).data);
          setState((s) => s && {
            ...s, clock: t.clock, speed_now: t.speed_now, thinking: t.thinking,
            volunteers: s.volunteers.map((v) => (t.at[v.id] ? { ...v, lat: t.at[v.id][0], lng: t.at[v.id][1] } : v)),
            drops: s.drops.map((d) => (d.id in t.eta ? { ...d, eta: t.eta[d.id] } : d)),
            lots: s.lots.map((l) => (l.id in t.temp ? { ...l, temp_c: t.temp[l.id] } : l)),
          });
        });
      })
      .catch((e: ApiError) => !closed && (e.status === 404 ? setGone(true) : setOffline(true)));
    return () => { closed = true; source?.close(); };
  }, [sid]);

  const say = useCallback((text: string) => {
    setNotice(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(""), 6000);
  }, []);
  const act = useCallback(async (path: string, body: unknown = {}) => {
    try {
      await call(`/api/s/${sid}${path}`, body);
      return true;
    } catch (e) {
      say((e as Error).message);
      return false;
    }
  }, [sid, say]);
  return { sid, state, gone, offline, notice, say, act };
}

/** While a phone page is open, the demo stops answering for that person. */
export function usePresence(sid: string, side: "volunteer" | "recipient", id: string) {
  useEffect(() => {
    const path = `/api/s/${sid}/${side}/${id}`;
    const beat = () => { if (!document.hidden) call(`${path}/here`, {}).catch(() => undefined); };
    const leave = () => { navigator.sendBeacon?.(`${API}${path}/leave`); };
    beat();
    const t = window.setInterval(beat, 8000);
    window.addEventListener("pagehide", leave);
    return () => { window.clearInterval(t); window.removeEventListener("pagehide", leave); call(`${path}/leave`, {}).catch(() => undefined); };
  }, [sid, side, id]);
}
