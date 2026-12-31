import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { language, server, t as say } from "../i18n";
import type { Point } from "../lib/types";
import { Leaf } from "./Leaf";
import type { VehicleKind, VehicleState } from "./Models";
import { Bowl, Landmarks, Tent, Vehicle } from "./Models";
import type { Tag } from "./Stage";
import { Route, Stage } from "./Stage";
import { toXZ } from "./geo";

interface Run { id: string; name: string; at: Point; points: Point[] }
interface Data { hall: Point; runs: Run[] }
const CREW: [string, VehicleKind][] = [["Ravi", "Van"], ["Asha", "Auto"], ["Imran", "Van"], ["Divya", "Car"], ["Joseph", "Auto"], ["Kiran", "Car"]];
const SPEED = 5.4, BATCH = 40;

interface Trip {
  who: number; run: number; path: [number, number][]; far: number[]; along: number; wait: number; state: VehicleState; track: { x: number; z: number };
  /** where a helper stops to take the food over, and whose food it is */
  meet: number | null; helps: number | null; gone: boolean;
}

function measure(points: Point[]) {
  const path = points.map(toXZ), far = [0];
  for (let i = 1; i < path.length; i++) far.push(far[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  return { path, far };
}
function put(t: Trip) {
  const s = Math.min(t.along, t.far[t.far.length - 1]);
  let i = 1;
  while (i < t.far.length - 1 && t.far[i] < s) i++;
  const k = (s - t.far[i - 1]) / Math.max(t.far[i] - t.far[i - 1], .001), a = t.path[i - 1], b = t.path[i];
  t.track.x = a[0] + (b[0] - a[0]) * k; t.track.z = a[1] + (b[1] - a[1]) * k;
}

/** A small, scripted city for the front page. Break any van and the nearest free one takes its food on. */
export function HeroCity({ onStory, poke, scroll, still }: { onStory: (text: string, delivered: number, kind?: "trouble") => void; poke: number; scroll: { get: () => number }; still: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [, redraw] = useState(0);
  const world = useRef<{ trips: Trip[]; got: number[]; delivered: number; next: number }>({ trips: [], got: [], delivered: 0, next: 0 });
  const tell = useRef(onStory);
  tell.current = onStory;
  const [near, setNear] = useState(false);
  useEffect(() => { fetch("/hero.json").then((r) => r.json()).then(setData).catch(() => undefined); }, []);

  const send = (d: Data, who: number, run: number, wait: number): Trip => {
    const t: Trip = { who, run, ...measure(d.runs[run].points), along: 0, wait, state: "loaded", track: { x: 0, z: 0 }, meet: null, helps: null, gone: false };
    put(t);
    return t;
  };
  useEffect(() => {
    if (!data) return;
    world.current = { trips: [0, 1, 2, 3].map((i) => { const t = send(data, i, i, 0); t.along = [12, 3, 20, 8][i]; put(t); return t; }), got: data.runs.map(() => 0), delivered: 0, next: 4 };
    redraw((n) => n + 1);
  }, [data]);

  const breakIt = (t: Trip) => {
    if (!data || t.state === "broken" || t.gone) return;
    const w = world.current, busy = new Set(w.trips.filter((x) => !x.gone).map((x) => x.who));
    t.state = "broken";
    const free = CREW.findIndex((_, i) => !busy.has(i)), name = CREW[t.who][0];
    if (free < 0) { tell.current(say("{who} broke down too. Everyone is out, so the food waits for the next free driver.", { who: server(name) }), w.delivered, "trouble"); redraw((n) => n + 1); return; }
    const help = send(data, free, t.run, .5);
    help.state = "going"; help.meet = t.along; help.helps = t.who;
    w.trips.push(help);
    tell.current(say("{who} broke down with {n} meals on board. {driver} is on the way.", { who: server(name), n: BATCH, driver: server(CREW[free][0]) }), w.delivered, "trouble");
    redraw((n) => n + 1);
  };
  const lastPoke = useRef(poke);
  useEffect(() => {
    if (poke === lastPoke.current) return;
    lastPoke.current = poke;
    const t = world.current.trips.filter((x) => x.state === "loaded" && !x.gone).sort((a, b) => Math.abs(a.along - 14) - Math.abs(b.along - 14))[0];
    if (t) breakIt(t);
  });

  const Drive = () => {
    useFrame((_, dt) => {
      if (!data || still) return;
      const w = world.current, step = Math.min(dt, .1);
      let changed = false;
      for (const t of w.trips) {
        if (t.gone || t.state === "broken") continue;
        if (t.wait > 0) { t.wait -= step; continue; }
        const end = t.meet ?? t.far[t.far.length - 1];
        t.along = Math.min(end, t.along + step * SPEED * (t.state === "going" ? 1.7 : 1));
        put(t);
        if (t.along < end) continue;
        changed = true;
        if (t.meet !== null) {
          const old = w.trips.find((x) => x.who === t.helps && x.state === "broken" && !x.gone);
          if (old) old.gone = true;
          t.meet = null; t.state = "loaded"; t.wait = 1.1;
          tell.current(say("{who} has the food and is carrying on to {place}.", { who: server(CREW[t.who][0]), place: server(data.runs[t.run].name) }), w.delivered);
        } else {
          t.gone = true; w.delivered += BATCH; w.got[t.run] = Math.min(1, w.got[t.run] + .25);
          if (w.got.every((g) => g >= 1)) w.got = w.got.map(() => .25);
          tell.current("", w.delivered);
        }
      }
      const out = w.trips.filter((t) => !t.gone);
      if (out.length < 4) {
        const busy = new Set(out.map((t) => t.who)), who = CREW.findIndex((_, i) => !busy.has(i));
        // a van that is still waiting for help comes first
        const stuck = out.find((t) => t.state === "broken" && !out.some((h) => h.helps === t.who && h.meet !== null));
        if (stuck && who >= 0) { const h = send(data, who, stuck.run, 0); h.state = "going"; h.meet = stuck.along; h.helps = stuck.who; out.push(h); } else if (who >= 0) out.push(send(data, who, w.next++ % data.runs.length, .6));
        changed = true;
      }
      if (changed) { w.trips = out; redraw((n) => n + 1); }
    });
    return null;
  };
  const driveRef = useRef(Drive);
  driveRef.current = Drive;
  const Runner = useMemo(() => function Runner() { return driveRef.current(); }, []);

  useEffect(() => { let id = 0; const read = () => { setNear(scroll.get() > .35); id = window.setTimeout(read, 200); }; read(); return () => window.clearTimeout(id); }, [scroll]);
  const w = world.current;
  const clear = useMemo(() => (data ? [toXZ(data.hall), ...data.runs.map((r) => toXZ(r.at)), [11, -1] as [number, number], [8, -1] as [number, number], [14, -1] as [number, number], [24, 40] as [number, number], [18, 40] as [number, number], [29, 38] as [number, number]] : []), [data]);
  const [frame, setFrame] = useState(() => [window.innerWidth, window.innerHeight]);
  useEffect(() => { const f = () => setFrame([window.innerWidth, window.innerHeight]); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  const wide = frame[0] > 900, reach = 73, turn = -.42;
  // slide the leaf far enough right to clear the headline, whatever the shape of the window
  const shape = frame[0] / Math.max(frame[1], 608), slide = (reach / 1.18) * shape * .6 * Math.max(1, 1.75 / shape);
  const opening = { x: -Math.cos(turn) * slide, z: Math.sin(turn) * slide + 5, reach, pitch: .76, turn };
  const tags: Tag[] = w.trips.filter((t) => !t.gone).map((t) => ({
    id: `h-${t.who}`, at: () => t.track, high: 8.4, front: t.state === "broken",
    node: <span className={`narrow block rounded-md px-1.5 pt-1 pb-0.5 text-sm leading-none font-bold whitespace-nowrap shadow ${t.state === "broken" ? "bg-kumkum text-white" : t.state === "loaded" ? "bg-turmeric text-ink" : "bg-white text-ink"}`}>{server(CREW[t.who][0])}{t.state === "broken" ? `: ${say("broke down")}` : t.state === "loaded" ? `: ${say("{n} meals", { n: BATCH })}` : `: ${say("on the way")}`}</span>,
  }));
  if (!data) return null;
  return (
    <Stage shot={near ? { x: 4, z: 6, reach: 24, pitch: .62, turn: .25 } : wide ? opening : { x: 6, z: language() === "en" ? -44 : -53, reach: 62, pitch: .9, turn: -.5 }} sway={!still && wide} tags={tags} label={say("Map of Mysuru with vehicles, shelters and routes")}>
      {(city, detail) => (
        <>
          <Leaf city={city} detail={detail} keepClear={clear} />
          <Landmarks />
          <Tent at={toXZ(data.hall)} meals={400} size={1.2} />
          {data.runs.map((r, i) => <Bowl key={r.id} at={toXZ(r.at)} part={w.got[i] ?? 0} open coming={w.trips.some((t) => t.run === i && !t.gone)} size={1.35} />)}
          {w.trips.filter((t) => !t.gone).map((t) => <Vehicle key={`${t.who}-${t.run}-${t.helps}`} kind={CREW[t.who][1]} state={t.state} track={t.track} snap={14} size={1.75} onPick={t.state === "loaded" ? () => breakIt(t) : undefined} />)}
          {[...new Set(w.trips.filter((t) => !t.gone).map((t) => t.run))].map((i) => <Route key={i} points={data.runs[i].points} now />)}
          <Runner />
        </>
      )}
    </Stage>
  );
}
