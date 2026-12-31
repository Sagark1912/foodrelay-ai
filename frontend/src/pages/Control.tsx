import { motion } from "motion/react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import type { Pick } from "../city/CityMap";
import { has3D } from "../city/warm";
import { AgentPanel, PreviewPlan } from "../components/AgentPanel";
import { FallingTickets } from "../components/Falling";
import { Finish } from "../components/Finish";
import { LeafMap } from "../components/LeafMap";
import { Qr } from "../components/Qr";
import { Rail } from "../components/Rail";
import { Approve } from "../components/Approve";
import { Guide } from "../components/Guide";
import { SignOff } from "../components/SignOff";
import { Stats } from "../components/Stats";
import { Icon } from "../components/Icons";
import { DeliveryWindow } from "../components/Window";
import { server, t } from "../i18n";
import { useRescue } from "../lib/api";
import { byId, span, spare, statusText, time } from "../lib/format";
import { play } from "../lib/sound";
import type { Drop, PlanOption } from "../lib/types";
import { isActive } from "../lib/types";
import { SoundButton } from "./Landing";

const CityMap = lazy(() => import("../city/CityMap").then((m) => ({ default: m.CityMap })));

export function Clock() {
  const { state, act } = useRescue();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="figure figures px-1 text-3xl leading-none">{time(state.clock)}</span>
      <SoundButton bar />
      <button aria-label={state.paused ? t("Resume") : t("Pause")} className="btn btn-bar px-3 sm:px-4" onClick={() => act("/clock", { paused: !state.paused })}><Icon name={state.paused ? "play" : "pause"} size={18} /><span className="max-sm:hidden">{state.paused ? t("Resume") : t("Pause")}</span></button>
      <label className="sr-only" htmlFor="speed">{t("Demo speed")}</label>
      <select id="speed" className="min-h-11 cursor-pointer rounded-full bg-white px-3.5 font-medium hover:bg-steel-light" value={state.speed} onChange={(e) => act("/clock", { speed: Number(e.target.value) })}>
        {[1, 10, 30, 60].map((s) => <option key={s} value={s}>{s === 1 ? t("Real time") : t("{n}× speed", { n: s })}</option>)}
      </select>
    </div>
  );
}

function Trouble({ placing, onPlace }: { placing: boolean; onPlace?: () => void }) {
  const { state, act } = useRescue();
  const live = state.drops.filter(isActive);
  const road = live.some((d) => d.status === "to_dropoff");
  const all = [["cancel", t("Volunteer cancels")], ["breakdown", t("Vehicle breaks down")], ["shelter", t("Shelter closes")], ["traffic", t("Traffic jam")], ["silent", t("No answer")], ["cold", t("Food goes cold")], ["probe", t("Probe fails")]];
  const can: Record<string, boolean> = {
    cancel: live.some((d) => !["to_dropoff", "arrived"].includes(d.status)), breakdown: live.some((d) => d.status !== "arrived"), shelter: live.some((d) => d.status !== "arrived"),
    traffic: live.some((d) => d.status !== "arrived"), silent: live.some((d) => d.status === "asking" && d.volunteer_reply === "pending"), cold: road, probe: road,
  };
  return (
    <section aria-label={t("Make something go wrong")} className="px-4 pt-3.5 pb-3">
      <label className="float-right ml-4 flex min-h-8 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="h-4.5 w-4.5 accent-ink" checked={state.approval} onChange={(e) => act("/approval", { on: e.target.checked })} />{t("Ask me before changing plans")}</label>
      <h2 className="mb-2 text-lg">{t("Make something go wrong")} <span className="text-base font-normal tracking-normal text-ink-soft">{t("or pull a ticket down, or click the map")}</span></h2>
      <div className="flex flex-wrap gap-1.5">
        {all.map(([kind, label]) => <button key={kind} className={`btn min-h-10 px-3 text-sm ${kind === "traffic" && placing ? "bg-kumkum text-white" : "btn-trouble"}`} disabled={!can[kind]} aria-pressed={kind === "traffic" && onPlace ? placing : undefined}
          onClick={() => (kind === "traffic" && onPlace ? onPlace() : act("/break", { kind }))}>{kind === "traffic" && placing ? t("Click a road") : label}</button>)}
      </div>
    </section>
  );
}

/** A driver or shelter picked on the map, with everything you can do to them. */
function PlaceCard({ picked, onClose }: { picked: NonNullable<Pick>; onClose: () => void }) {
  const { state, sid, act } = useRescue();
  const v = picked.kind === "van" ? byId(state.volunteers, picked.id) : undefined, r = picked.kind === "shelter" ? byId(state.recipients, picked.id) : undefined;
  if (!v && !r) return null;
  const mine = state.drops.filter((d) => isActive(d) && (v ? d.volunteer_id === v.id : d.recipient_id === r!.id));
  const carrying = mine.some((d) => d.status === "to_dropoff" || d.status === "arrived"), coming = mine.reduce((n, d) => n + d.meals, 0);
  const hot = v && state.lots.find((l) => l.volunteer_id === v.id && l.place === "vehicle" && l.meals);
  const url = `${location.origin}/r/${sid}/${v ? "volunteer" : "shelter"}/${picked.id}`;
  return (
    <motion.section key={picked.id} aria-label={server(v ? v.name : r!.name)} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 320, damping: 26 }} className="absolute inset-x-3 bottom-3 z-[900] max-h-[calc(100%-1.5rem)] overflow-y-auto rounded-lg bg-white p-4 shadow-ticket sm:right-auto sm:w-[24rem]">
      <div className="flex items-start justify-between gap-3"><h2 className="text-2xl">{server(v ? v.name : r!.name)}</h2><button className="btn btn-plain min-h-9 px-3" onClick={onClose}>{t("Close")}</button></div>
      {v && <p className="mt-1 text-lg leading-snug">{t("{vehicle} for {n} meals.", { vehicle: server(v.vehicle), n: v.capacity })} {v.status === "broken" ? t("Broken down.") : v.status === "offline" ? t("Not available.") : mine.length ? `${statusText(state, mine[0])}.` : t("Free, and waiting for a call.")}{hot?.temp_c != null && ` ${t("Food is at {t} °C.", { t: hot.temp_c.toFixed(1) })}`}</p>}
      {r && <><p className="mt-1 text-lg leading-snug">{r.open ? [r.received && t("{n} received", { n: r.received }), coming && t("{n} coming", { n: coming }), t("Room for {n} more", { n: r.room })].filter(Boolean).join(". ") + "." : t("Closed: {why}.", { why: server(r.closed_reason) })}</p>
        <p className="mt-1 leading-snug text-ink-soft">{r.days_since_last ? t("Last delivery {n} days ago.", { n: r.days_since_last }) : t("Had a delivery today.")} {t("Need: {n} out of 100.", { n: r.need })}{r.avoids.length > 0 && ` ${t("Can't take {what}.", { what: server(r.avoids.join(", ")) })}`}</p></>}
      <div className="mt-3 flex flex-wrap gap-2">
        {v && (v.status !== "available" ? <button className="btn btn-leaf" onClick={() => act(`/volunteer/${v.id}/back`)}>{t("Bring {who} back", { who: server(v.name) })}</button> : <>
          {!carrying && <button className="btn btn-stop" onClick={() => act(`/volunteer/${v.id}/cancel`)}>{t("{who} cancels", { who: server(v.name) })}</button>}
          <button className="btn btn-stop" onClick={() => act(`/volunteer/${v.id}/breakdown`)}>{t("Vehicle breaks down")}</button>
          {hot && <button className="btn btn-stop" onClick={() => act("/break", { kind: "cold", drop_id: mine.find((d) => d.status === "to_dropoff")?.id })}>{t("Food goes cold")}</button>}</>)}
        {r && <button className={`btn ${r.open ? "btn-stop" : "btn-leaf"}`} onClick={() => act(`/recipient/${r.id}/set`, { open: !r.open })}>{r.open ? t("Close this shelter") : t("Open it again")}</button>}
      </div>
      <div className="mt-3 flex items-center gap-3 border-t border-steel-dark/60 pt-3"><Qr text={url} size={92} label={t("Scan to take over on a real phone.")} /><p className="leading-snug">{t("Scan to take over on a real phone.")} <a className="font-semibold text-leaf underline underline-offset-2" href={url} target="_blank" rel="noreferrer">{t("Open it in a new tab")}</a></p></div>
    </motion.section>
  );
}

function Details({ d, onClose }: { d: Drop; onClose: () => void }) {
  const { state, sid, act } = useRescue();
  const v = byId(state.volunteers, d.volunteer_id)!;
  const r = byId(state.recipients, d.recipient_id)!;
  const [side, setSide] = useState<"volunteer" | "shelter">("volunteer");
  const url = `${location.origin}/r/${sid}/${side}/${side === "volunteer" ? v.id : r.id}`;
  const lot = byId(state.lots, d.lot_id);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <section data-details aria-label={t("Deliveries")} className="absolute inset-x-3 bottom-3 z-[900] max-h-[calc(100%-1.5rem)] overflow-y-auto rounded-lg bg-white p-4 shadow-ticket sm:left-auto sm:w-[25rem]">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xl">{t("{n} meals to {place}", { n: d.meals, place: server(r.name) })}</h2>
        <button className="btn btn-plain min-h-9 px-3" onClick={onClose}>{t("Close")}</button>
      </div>
      <p className="mt-1 leading-snug">{t("{who} drives: {vehicle}, up to {n} meals.", { who: server(v.name), vehicle: server(v.vehicle), n: v.capacity })} {statusText(state, d)}.{isActive(d) && d.status !== "arrived" && ` ${t("Due {time}, with {span} to spare.", { time: time(d.eta), span: span(spare(state, d)) })}`}</p>
      {lot && d.status === "to_dropoff" && <p className="mt-1 leading-snug">{lot.probe_fault ? t("The probe failed. Measure the food yourself when it arrives.") : lot.temp_c != null && t("Food is at {t} °C.", { t: lot.temp_c.toFixed(1) })}</p>}
      {d.drop_route?.source === "estimate" && <p className="mt-1 text-sm text-ink-soft">{t("Travel time is an estimate, because the road service didn't answer.")}</p>}
      {isActive(d) && d.status !== "arrived" && <div className="mt-3 flex flex-wrap gap-2">
        {d.status !== "to_dropoff" && <button className="btn btn-stop" onClick={() => act(`/volunteer/${v.id}/cancel`)}>{t("{who} cancels", { who: server(v.name) })}</button>}
        <button className="btn btn-stop" onClick={() => act(`/volunteer/${v.id}/breakdown`)}>{t("Vehicle breaks down")}</button>
      </div>}
      {isActive(d) && (
        <div className="mt-3 flex gap-4 border-t border-steel-dark/60 pt-3">
          <Qr text={url} size={128} label={t("Scan to take over on a real phone.")} />
          <div className="grid content-start gap-2">
            <p className="leading-snug font-semibold">{t("Scan to take over on a real phone.")}</p>
            <div className="flex gap-1" role="group" aria-label={t("Scan to take over on a real phone.")}>
              {([["volunteer", server(v.name)], ["shelter", server(r.area)]] as const).map(([k, n]) => <button key={k} aria-pressed={side === k} onClick={() => setSide(k)} className={`rounded-md px-2.5 pt-1.5 pb-1 text-sm leading-tight font-semibold ${side === k ? "bg-leaf text-white" : "bg-steel-light"}`}>{n}</button>)}
            </div>
            <a className="font-semibold text-leaf underline underline-offset-2" href={url} target="_blank" rel="noreferrer">{t("Open it in a new tab")}</a>
          </div>
        </div>
      )}
    </section>
  );
}

/** Sounds that follow the rescue, so you can look away and still know. */
function useNarration() {
  const { state } = useRescue();
  const last = useRef(state.events[state.events.length - 1]?.id ?? 0);
  useEffect(() => {
    const fresh = state.events.filter((e) => e.id > last.current);
    if (!fresh.length) return;
    last.current = fresh[fresh.length - 1].id;
    const kinds = new Set(fresh.map((e) => e.kind));
    if (kinds.has("done")) play("finish"); else if (kinds.has("trouble") || kinds.has("blocked")) play("trouble"); else if (kinds.has("delivered")) play("bell"); else if (kinds.has("confirmed")) play("print");
  }, [state.events]);
}

export function Control() {
  const { state, sid, act } = useRescue();
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<Pick>(null);
  const [plan, setPlan] = useState<PlanOption | null>(null);
  const [placing, setPlacing] = useState(false);
  const [flat, setFlat] = useState(() => { try { return localStorage.getItem("foodrelay-map") === "flat"; } catch { return false; } });
  const [three, setThree] = useState<boolean | null>(null);
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const open = useRef(new Set(state.donations.filter((d) => d.status === "approved" || d.status === "awaiting_signoff").map((d) => d.id)));
  useNarration();
  useEffect(() => { setThree(has3D()); }, []);
  useEffect(() => {
    for (const d of state.donations) {
      if (d.status === "approved" || d.status === "awaiting_signoff") open.current.add(d.id);
      if (d.status === "closed" && open.current.delete(d.id)) { setClosedAt(d.id); setSelected(null); setPicked(null); }
    }
  }, [state.donations]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setPicked(null); setSelected(null); setPlacing(false); } }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  const waiting = state.donations.filter((d) => d.status === "awaiting_signoff"), toApprove = state.proposals.length > 0;
  const current = [...state.donations].reverse().find((d) => d.status === "approved") ?? [...state.donations].reverse().find((d) => d.status === "closed") ?? state.donations[0];
  const drop = state.drops.find((d) => d.id === selected);
  const closed = state.donations.filter((d) => d.status === "closed" || d.status === "blocked");
  const solid = three === true && !flat;
  const choose = (id: string | null) => { setPicked(null); setSelected(id); };
  const switchMap = () => { setFlat(!flat); setPlacing(false); setPicked(null); try { localStorage.setItem("foodrelay-map", flat ? "3d" : "flat"); } catch { /* private mode */ } };
  const finished = byId(state.donations, closedAt);
  return (
    <main>
      <FallingTickets />
      <Guide />
      <div className="grid items-start gap-2.5 lg:grid-cols-[minmax(0,1fr)_23rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="grid min-w-0 gap-2.5">
        <Stats donationId={current.id} />
        <Rail selected={selected} onSelect={choose} />
        <div className="flex min-w-0 flex-col overflow-hidden rounded-xl bg-steel-light">
          {state.started && <Trouble placing={placing} onPlace={solid ? () => { setPlacing(!placing); setPicked(null); setSelected(null); } : undefined} />}
          <div className={`relative isolate h-[56vh] min-h-[25rem] ${solid ? "bg-linear-to-b from-[#c3d3ca] to-[#eef2ee]" : ""}`}>
            {three !== null && (solid
              ? <Suspense fallback={null}><CityMap picked={picked ?? (drop && isActive(drop) ? { kind: "van", id: drop.volunteer_id } : null)} onPick={(p) => { setSelected(null); setPicked(p); }} plan={plan} placing={placing} celebrate={!!finished}
                onPlace={([lat, lng]) => { setPlacing(false); act("/break", { kind: "traffic", lat, lng }); }} /></Suspense>
              : <LeafMap selected={selected} onSelect={choose} />)}
            {three && <button className="btn btn-bar absolute top-3 right-3 z-[800] min-h-10 px-4" onClick={switchMap}>{flat ? t("3D map") : t("Flat map")}</button>}
            {placing && <p role="status" className="pointer-events-none absolute inset-x-0 bottom-4 z-[800] mx-auto w-max max-w-[90%] rounded-lg bg-ink px-4 py-2.5 font-medium text-white">{t("Click a road to block it for 40 minutes")}</p>}
            {drop && !finished && <Details d={drop} onClose={() => setSelected(null)} />}
            {picked && !drop && !placing && !finished && <PlaceCard picked={picked} onClose={() => setPicked(null)} />}
            {state.paused && !finished && <div className="pointer-events-none absolute inset-x-0 top-3 z-[850] flex justify-center"><button className="btn btn-leaf pointer-events-auto px-5 shadow-ticket" onClick={() => act("/clock", { paused: false })}>{t("The clock is paused. Resume")}</button></div>}
            {finished && <Finish key={finished.id} d={finished} onClose={() => setClosedAt(null)} />}
          </div>
          <DeliveryWindow donationId={current.id} />
        </div>
        </div>
        <aside className={`min-h-0 overflow-hidden rounded-xl bg-steel-light lg:sticky lg:top-3 lg:order-none lg:flex lg:h-[calc(100dvh-13rem)] lg:min-h-[34rem] lg:flex-col ${waiting.length || toApprove ? "order-first" : ""}`}>
          {waiting.length > 0 && <div className="relative min-h-0 overflow-y-auto lg:max-h-[100%]">{waiting.map((d) => <SignOff key={d.id} d={d} />)}</div>}
          {!waiting.length && toApprove && <div className="max-h-[72%] min-h-0 shrink-0 overflow-y-auto">{state.proposals.map((p) => <PreviewPlan.Provider key={p.id} value={setPlan}><Approve p={p} /></PreviewPlan.Provider>)}</div>}
          {state.started && <div className="min-h-0 flex-1"><PreviewPlan.Provider value={setPlan}><AgentPanel /></PreviewPlan.Provider></div>}
        </aside>
      </div>
      <footer className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-1 pt-2 text-sm text-ink-soft">
        <span>{t("Every person and organisation here is invented. Roads and travel times are real.")} © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</span>
        {!state.ai && <span className="font-semibold text-kumkum">{t("The AI service is unavailable, so backup rules are deciding.")}</span>}
        <span className="ml-auto flex gap-4">
          <Link href={`/r/${sid}/passport/${current.id}`} className="font-semibold text-leaf underline underline-offset-2">{t("Food passport")} {current.id}</Link>
          {closed.length > 0 && <a href="/start" className="font-semibold text-leaf underline underline-offset-2">{t("Start a new rescue")}</a>}
        </span>
      </footer>
    </main>
  );
}
