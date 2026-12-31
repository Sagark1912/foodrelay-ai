import { useMemo, useRef, useState } from "react";
import { server, t } from "../i18n";
import { useRescue } from "../lib/api";
import { byId } from "../lib/format";
import type { Drop, PlanOption, Point } from "../lib/types";
import { isActive } from "../lib/types";
import { Leaf } from "./Leaf";
import type { Track, VehicleKind, VehicleState } from "./Models";
import { Bowl, Jam, Landmarks, Petals, Tent, Vehicle } from "./Models";
import type { Shot, Tag } from "./Stage";
import { Arc, Route, Stage } from "./Stage";
import { toLatLng, toXZ } from "./geo";

export type Pick = { kind: "van" | "shelter" | "donor"; id: string } | null;
const HOME: Shot = { x: -7, z: 1, reach: 44, pitch: .95 };
/** On a narrow phone screen the countdown sits above the city instead of beside it. */
const HOME_TALL: Shot = { x: 1, z: -4, reach: 46, pitch: 1.05 };
const Name = ({ children, tone = "leaf", big = false }: { children: React.ReactNode; tone?: "leaf" | "yellow" | "red" | "dark"; big?: boolean }) => (
  <span className={`narrow block rounded-md px-1.5 pt-1 pb-0.5 leading-none font-bold whitespace-nowrap shadow ${big ? "text-[15px]" : "text-[13px]"} ${tone === "yellow" ? "bg-turmeric text-ink" : tone === "red" ? "bg-kumkum text-white" : tone === "dark" ? "bg-brinjal text-white" : "bg-white text-ink"}`}>{children}</span>
);

export function CityMap({ picked, onPick, plan, placing, onPlace, celebrate }: {
  picked: Pick; onPick: (p: Pick) => void; plan: PlanOption | null; placing: boolean; onPlace: (at: Point) => void; celebrate: boolean;
}) {
  const { state } = useRescue();
  const tracks = useRef<Record<string, Track>>({});
  const [ghost, setGhost] = useState<[number, number] | null>(null);
  for (const v of state.volunteers) {
    const [x, z] = toXZ([v.lat, v.lng]);
    const t = (tracks.current[v.id] ??= { x, z });
    t.x = x; t.z = z;
  }
  const drivers = state.volunteers.filter((v) => v.checklist_ok);
  const active = state.drops.filter(isActive);
  const look = (id: string): VehicleState => {
    if (byId(state.volunteers, id)!.status === "broken") return "broken";
    const mine = active.filter((d) => d.volunteer_id === id);
    return mine.some((d) => d.status === "to_dropoff" || d.status === "arrived") ? "loaded" : mine.length ? "going" : "idle";
  };
  const donors = state.donors.filter((d) => state.donations.some((x) => x.donor_id === d.id && x.status !== "closed") || d.id === "hall");
  const here = (id: string) => state.lots.filter((l) => l.place === "donor" && state.donations.some((x) => x.id === l.donation_id && x.donor_id === id)).reduce((n, l) => n + l.meals, 0)
    || (state.started ? 0 : state.donations.filter((d) => d.donor_id === id && d.status === "awaiting_signoff").reduce((n, d) => n + d.meals, 0));
  const clear = useMemo(() => [...state.donors.map((d) => toXZ([d.lat, d.lng])), ...state.recipients.map((r) => toXZ([r.lat, r.lng])), [11, -1] as [number, number], [8, -1] as [number, number], [14, -1] as [number, number], [24, 40] as [number, number], [18, 40] as [number, number], [29, 38] as [number, number]],
    // places never move
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

  const van = picked?.kind === "van" ? tracks.current[picked.id] : null;
  const shelter = picked?.kind === "shelter" ? byId(state.recipients, picked.id) : null;
  const shot: Shot = van ? { x: Math.round(van.x / 6) * 6, z: Math.round(van.z / 6) * 6 + 2, reach: 19, pitch: .72 } : shelter ? (([x, z]) => ({ x, z: z + 2, reach: 19, pitch: .72 }))(toXZ([shelter.lat, shelter.lng])) : window.innerWidth < 700 ? HOME_TALL : HOME;

  const small = window.innerWidth < 700, count = (n: number, words: string) => (small ? n : t(words, { n })); // narrow screens get the number alone
  const tags: Tag[] = [
    ...donors.map((d): Tag => { const [x, z] = toXZ([d.lat, d.lng]), n = here(d.id); return { id: `d-${d.id}`, at: () => ({ x, z }), high: 8.6, front: true, node: <Name tone={n ? "yellow" : "leaf"} big>{server(d.kind)}{n ? `: ${count(n, "{n} meals")}` : ""}</Name> }; }),
    ...state.recipients.map((r): Tag => {
      const [x, z] = toXZ([r.lat, r.lng]), coming = active.filter((d) => d.recipient_id === r.id).reduce((n, d) => n + d.meals, 0);
      return { id: `r-${r.id}`, at: () => ({ x, z }), high: 5.2, node: <Name tone={!r.open ? "red" : "leaf"}>{server(r.area)}{!r.open ? `, ${t("closed")}` : r.received ? `: ${count(r.received, "{n} received")}` : coming ? `: ${count(coming, "{n} coming")}` : ""}</Name> };
    }),
    ...drivers.map((v): Tag => {
      const s = look(v.id), t = tracks.current[v.id], load = state.lots.find((l) => l.volunteer_id === v.id && l.place === "vehicle" && l.meals);
      return { id: `v-${v.id}`, at: () => t, high: s === "idle" ? 4.4 : 6.6, front: s !== "idle", node: <Name tone={s === "broken" ? "red" : s === "loaded" ? "yellow" : "dark"}>{server(v.name)}{load ? `, ${load.meals}${load.temp_c != null ? ` at ${Math.round(load.temp_c)}°` : ""}` : ""}</Name> };
    }),
  ];
  if (state.jam) { const [x, z] = toXZ([state.jam.lat, state.jam.lng]); tags.push({ id: "jam", at: () => ({ x, z }), high: 3, front: true, node: <Name tone="red" big>{t("Traffic jam")}</Name> }); }
  if (plan) plan.moves.forEach(([who, to, meals]) => { const r = byId(state.recipients, to)!, lotAt = state.lots.find((l) => l.id === plan.lot_id) ?? state.lots[0]; if (!lotAt) return; const [ax, az] = toXZ([lotAt.lat, lotAt.lng]), [bx, bz] = toXZ([r.lat, r.lng]); tags.push({ id: `p-${who}-${to}`, at: () => ({ x: (ax + bx) / 2, z: (az + bz) / 2 }), high: 8, front: true, node: <span className="narrow block rounded-md bg-white px-2 pt-1 pb-0.5 text-base leading-none font-medium whitespace-nowrap text-ink shadow">{t("{n} with {who}", { n: meals, who: server(byId(state.volunteers, who)!.name) })}</span> }); });
  const lit = (d: Drop) => !picked || (picked.kind === "van" ? d.volunteer_id === picked.id : picked.kind === "shelter" ? d.recipient_id === picked.id : true);
  const spot = (id: string) => { const r = byId(state.recipients, id)!; const [x, z] = toXZ([r.lat, r.lng]); return { x, z }; };
  const lot = state.lots.find((l) => l.id === plan?.lot_id) ?? state.lots[0];
  const pile = lot && (() => { const [x, z] = toXZ([lot.lat, lot.lng]); return { x, z }; })();

  return (
    <Stage shot={shot} free tags={tags} label={t("Map of Mysuru with vehicles, shelters and routes")} onMiss={() => !placing && onPick(null)} className={placing ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}>
      {(city, detail) => (
        <>
          <Leaf city={city} detail={detail} keepClear={clear} onGround={placing ? {
            move: (e) => setGhost([e.point.x, e.point.z]), out: () => setGhost(null),
            click: (e) => { if (e.delta < 6) { e.stopPropagation(); setGhost(null); onPlace(toLatLng(e.point.x, e.point.z)); } },
          } : undefined} />
          <Landmarks />
          {donors.map((d) => <Tent key={d.id} at={toXZ([d.lat, d.lng])} meals={here(d.id)} />)}
          {state.recipients.map((r) => <Bowl key={r.id} at={toXZ([r.lat, r.lng])} part={r.capacity ? r.received / r.capacity : 0} open={r.open} coming={active.some((d) => d.recipient_id === r.id)} onPick={placing ? undefined : () => onPick({ kind: "shelter", id: r.id })} />)}
          {drivers.map((v) => <Vehicle key={v.id} kind={v.vehicle as VehicleKind} state={look(v.id)} track={tracks.current[v.id]} snap={2.6} size={1.4} glow={picked?.id === v.id || (state.thinking && look(v.id) === "idle")} onPick={placing ? undefined : () => onPick({ kind: "van", id: v.id })} />)}
          {active.map((d) => {
            const carrying = d.status === "to_dropoff" || d.status === "arrived";
            return (
              <group key={d.id}>
                {d.pickup_route && !carrying && d.status !== "loading" && <Route points={d.pickup_route.points} now={d.status === "to_pickup"} faint={!lit(d) || !!plan} />}
                {d.drop_route && <Route points={d.drop_route.points} now={carrying} faint={!lit(d) || !!plan} />}
              </group>
            );
          })}
          {plan && pile && plan.moves.map(([who, to], i) => <group key={i}><Arc from={tracks.current[who]} to={pile} lift={9} color="#e6fb8a" /><Arc from={pile} to={spot(to)} lift={13} /></group>)}
          {state.jam && <Jam at={toXZ([state.jam.lat, state.jam.lng])} radius={state.jam.radius_km * 10} />}
          {placing && ghost && <Jam ghost at={ghost} radius={9} />}
          {celebrate && <Petals />}
        </>
      )}
    </Stage>
  );
}
