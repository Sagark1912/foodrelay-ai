import L from "leaflet";
import { useEffect, useRef } from "react";
import { language, server, t } from "../i18n";
import { useRescue } from "../lib/api";
import { byId } from "../lib/format";
import type { Drop, Point, State } from "../lib/types";
import { isActive } from "../lib/types";

interface City { roads: Record<string, Point[][]>; water: Point[][]; parks: Point[][] }
let city: Promise<City> | undefined;
const loadCity = (): Promise<City> => (city ??= fetch("/mysuru.json").then((r) => r.json()));

const HOME: L.LatLngBoundsExpression = [[12.279, 76.608], [12.343, 76.690]];
/** The first letter as people see it, with its vowel sign. */
const first = (s: string) => ("Segmenter" in Intl ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)][0]?.segment : s[0]) ?? "";
const icon = (html: string, className = "") => L.divIcon({ html, className, iconSize: [0, 0] });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const centred = (inner: string) => `<div class="pin" style="position:absolute;transform:translate(-50%,-14px);width:max-content">${inner}</div>`;

function donorPin(kind: string, waiting: number) {
  return icon(centred(`<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect x="2" y="2" width="26" height="26" rx="5" fill="#e6fb8a"/><path d="M8 12h14l-1.6 9.5a1.6 1.6 0 0 1-1.6 1.3h-7.6a1.6 1.6 0 0 1-1.6-1.3zM6.5 12h17M12 9.2a3 3 0 0 1 6 0" fill="none" stroke="#17191c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <span class="pin-name">${esc(server(kind))}${waiting ? `: ${waiting}` : ""}</span>`));
}

/** A bowl that fills as confirmed meals arrive. */
function shelterPin(area: string, received: number, coming: number, capacity: number, open: boolean, dim: boolean, above: boolean) {
  const part = capacity ? Math.min(1, received / capacity) : 0;
  const top = 25 - part * 13;
  const ring = open ? "#fff" : "#f0b3a6";
  const label = `<span class="pin-name">${esc(server(area))}${esc(!open ? `, ${t("closed")}` : received ? `: ${t("{n} received", { n: received })}` : coming ? `: ${t("{n} coming", { n: coming })}` : "")}</span>`;
  return icon(`<div class="pin" style="position:absolute;transform:translate(-50%,${above ? "-36px" : "-14px"});width:max-content">${above ? label : ""}<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true" style="opacity:${dim ? .75 : 1}"><clipPath id="b-${esc(area).replace(/\W/g, "")}"><path d="M3.5 12h23c0 7-4.6 13-11.5 13S3.5 19 3.5 12z"/></clipPath>
    <path d="M3.5 12h23c0 7-4.6 13-11.5 13S3.5 19 3.5 12z" fill="#17191c"/><rect x="0" y="${top}" width="30" height="30" fill="#e6fb8a" clip-path="url(#b-${esc(area).replace(/\W/g, "")})"/>
    <path d="M3.5 12h23c0 7-4.6 13-11.5 13S3.5 19 3.5 12z" fill="none" stroke="${ring}" stroke-width="2.4" stroke-linejoin="round"/>${open ? "" : '<path d="M8 5l14 21M22 5L8 26" stroke="#f0b3a6" stroke-width="2.4"/>'}</svg>${above ? "" : label}</div>`);
}

function vehiclePin(name: string, state: "idle" | "going" | "loaded" | "broken") {
  const fill = { idle: "#a9b8ae", going: "#fff", loaded: "#e6fb8a", broken: "#b3341f" }[state];
  const text = state === "broken" ? "#fff" : "#17191c";
  const size = state === "idle" ? 20 : 28;
  return icon(`<div style="position:absolute;transform:translate(-50%,-50%);display:grid;place-items:center;width:${size}px;height:${size}px;border-radius:50% 50% 50% 12%;background:${fill};color:${text};font-weight:750;font-size:${size * .5}px;line-height:1;padding-top:2px;box-shadow:0 0 0 2px #17191c" title="${esc(server(name))}">${state === "broken" ? "!" : esc(first(server(name)))}</div>`, "glide");
}

function vehicleState(state: State, id: string): "idle" | "going" | "loaded" | "broken" {
  const v = byId(state.volunteers, id)!;
  if (v.status === "broken") return "broken";
  const d = state.drops.filter((x) => x.volunteer_id === id && isActive(x));
  if (d.some((x) => x.status === "to_dropoff" || x.status === "arrived")) return "loaded";
  return d.length ? "going" : "idle";
}

export function LeafMap({ selected, onSelect }: { selected: string | null; onSelect: (id: string | null) => void }) {
  const { state } = useRescue();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(undefined);
  const marks = useRef(new Map<string, { m: L.Marker; look: string }>());
  const lines = useRef(new Map<string, { group: L.LayerGroup; look: string }>());
  const jam = useRef<L.Circle>(undefined);
  const pick = useRef(onSelect);
  pick.current = onSelect;

  useEffect(() => {
    const m = L.map(box.current!, { zoomControl: false, attributionControl: true, minZoom: 11, maxZoom: 16, zoomSnap: .25, preferCanvas: true, scrollWheelZoom: false });
    m.attributionControl.setPrefix(false).addAttribution('Roads © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>');
    L.control.zoom({ position: "bottomright" }).addTo(m);
    const fit = () => box.current && m.fitBounds(HOME, { paddingTopLeft: [10, m.getSize().x > 700 ? 64 : 20], paddingBottomRight: [10, 24], animate: false });
    fit();
    const watch = new ResizeObserver(() => { m.invalidateSize({ animate: false }); fit(); });
    watch.observe(box.current!);
    m.on("click", () => pick.current(null));
    // Vehicles glide between updates, but must not lag behind the map when it is zoomed or resized.
    let settle = 0;
    const still = () => { box.current?.classList.add("still"); window.clearTimeout(settle); settle = window.setTimeout(() => box.current?.classList.remove("still"), 350); };
    m.on("zoomstart viewreset resize", still);
    const base = L.canvas({ padding: .4 });
    loadCity().then((c) => {
      if (!map.current) return;
      const add = (rows: Point[][], style: L.PolylineOptions, area = false) =>
        (area ? L.polygon(rows as L.LatLngExpression[][], style) : L.polyline(rows as L.LatLngExpression[][], style)).addTo(m);
      const quiet = { renderer: base, interactive: false } as const;
      c.parks.forEach((p) => L.polygon(p, { ...quiet, stroke: false, fillColor: "#1B6646", fillOpacity: 1 }).addTo(m));
      c.water.forEach((p) => L.polygon(p, { ...quiet, stroke: false, fillColor: "#2A7F86", fillOpacity: .85 }).addTo(m));
      add(c.roads["3"], { ...quiet, color: "#256B4A", weight: 1.3 });
      add(c.roads["2"], { ...quiet, color: "#378260", weight: 2 });
      add(c.roads["1"], { ...quiet, color: "#58A27C", weight: 3 });
    }).catch(() => undefined);
    map.current = m;
    return () => { window.clearTimeout(settle); watch.disconnect(); map.current = undefined; marks.current.clear(); lines.current.clear(); jam.current = undefined; m.remove(); };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const place = (key: string, at: Point, look: string, make: () => L.DivIcon, z = 0, click?: () => void) => {
      const old = marks.current.get(key);
      if (!old) {
        const mark = L.marker(at, { icon: make(), zIndexOffset: z, keyboard: false, interactive: !!click }).addTo(m);
        if (click) mark.on("click", click);
        marks.current.set(key, { m: mark, look });
      } else {
        const p = old.m.getLatLng();
        if (p.lat !== at[0] || p.lng !== at[1]) old.m.setLatLng(at);
        if (old.look !== look) { old.m.setIcon(make()).setZIndexOffset(z); old.look = look; }
      }
    };
    const used = new Set(state.donations.filter((d) => d.status !== "closed").map((d) => d.donor_id));
    for (const d of state.donors) {
      const key = `donor-${d.id}`;
      if (!used.has(d.id)) { marks.current.get(key)?.m.remove(); marks.current.delete(key); continue; }
      const here = state.lots.filter((l) => l.place === "donor" && state.donations.some((x) => x.id === l.donation_id && x.donor_id === d.id)).reduce((n, l) => n + l.meals, 0);
      place(key, [d.lat, d.lng], `${here}${language()}`, () => donorPin(d.kind, here), 300);
    }
    for (const r of state.recipients) {
      const coming = state.drops.filter((x) => x.recipient_id === r.id && isActive(x)).reduce((n, x) => n + x.meals, 0);
      const look = [r.received, coming, r.capacity, r.open, language()].join();
      place(`shelter-${r.id}`, [r.lat, r.lng], look, () => shelterPin(r.area, r.received, coming, r.capacity, r.open, !coming && !r.received, r.id === "nazarbad" || r.id === "gokulam"), 200);
    }
    for (const v of state.volunteers) {
      if (!v.checklist_ok) continue;
      const s = vehicleState(state, v.id);
      const drop = state.drops.find((x) => x.volunteer_id === v.id && isActive(x));
      place(`van-${v.id}`, [v.lat, v.lng], s + language(), () => vehiclePin(v.name, s), s === "idle" ? 100 : 500, () => drop && pick.current(drop.id));
    }
    const live = state.drops.filter((d) => isActive(d) && d.drop_route);
    const style = (d: Drop) => `${d.status}-${selected === d.id}-${selected === null}`;
    for (const [id, old] of lines.current) if (!live.some((d) => d.id === id && style(d) === old.look)) { old.group.remove(); lines.current.delete(id); }
    for (const d of live) {
      if (lines.current.has(d.id)) continue;
      const strong = selected === null || selected === d.id;
      const group = L.layerGroup().addTo(m);
      const draw = (points: Point[], now: boolean) => {
        L.polyline(points, { color: "#17191c", weight: now ? 7 : 5, opacity: strong ? .9 : .2, interactive: false }).addTo(group);
        L.polyline(points, { color: now ? "#e6fb8a" : "#e6ece7", weight: now ? 4 : 2.5, opacity: strong ? 1 : .3, dashArray: now ? undefined : "2 7", interactive: true }).on("click", (e) => { L.DomEvent.stopPropagation(e); pick.current(d.id); }).addTo(group);
      };
      const carrying = d.status === "to_dropoff" || d.status === "arrived";
      if (d.pickup_route && !carrying && d.status !== "loading") draw(d.pickup_route.points, d.status === "to_pickup");
      draw(d.drop_route!.points, carrying);
      lines.current.set(d.id, { group, look: style(d) });
    }
    if (state.jam && !jam.current) jam.current = L.circle([state.jam.lat, state.jam.lng], { radius: state.jam.radius_km * 1000, color: "#f0b3a6", weight: 2, dashArray: "4 5", fillColor: "#b3341f", fillOpacity: .4, interactive: false }).bindTooltip(t("Traffic jam"), { permanent: true, direction: "center" }).addTo(m);
    if (!state.jam && jam.current) { jam.current.remove(); jam.current = undefined; }
  }, [state, selected]);

  return <div ref={box} className="leafmap on-leaf h-full w-full" role="region" aria-label={t("Map of Mysuru with vehicles, shelters and routes")} />;
}
