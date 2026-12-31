import jsQR from "jsqr";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Qr } from "../components/Qr";
import { server, t } from "../i18n";
import { call, usePresence, useRescue } from "../lib/api";
import { byId, statusText, time } from "../lib/format";
import { play } from "../lib/sound";
import type { Drop } from "../lib/types";
import { isActive } from "../lib/types";

const Card = ({ paper = "#fff", children }: { paper?: string; children: React.ReactNode }) => (
  <motion.article initial={{ y: -90, rotate: -2, opacity: 0 }} animate={{ y: 0, rotate: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 240, damping: 18 }} className="ticket"><div className="ticket-paper px-4 pt-4 pb-6" style={{ ["--paper" as string]: paper }}>{children}</div></motion.article>
);

/** Phones buzz and chime when a new question arrives, because nobody watches a screen while driving or cooking. */
function useNudge(waiting: number) {
  const last = useRef(waiting);
  useEffect(() => { if (waiting > last.current) { navigator.vibrate?.([90, 60, 90]); play("print"); } last.current = waiting; }, [waiting]);
}
const Page = ({ children }: { children: React.ReactNode }) => <main className="mx-auto grid max-w-md content-start gap-4 p-4 pb-10">{children}</main>;

export function VolunteerPhone({ id }: { id: string }) {
  const { state, sid, act } = useRescue();
  usePresence(sid, "volunteer", id);
  const v = byId(state.volunteers, id);
  const mine = state.drops.filter((d) => d.volunteer_id === id && isActive(d)).sort((a, b) => a.eta - b.eta);
  useNudge(mine.filter((d) => d.status === "asking" && d.volunteer_reply === "pending").length);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const key = mine.map((d) => d.id).join();
  useEffect(() => { if (key) call<Record<string, string>>(`/api/s/${sid}/volunteer/${id}/codes`).then(setCodes).catch(() => undefined); }, [key, sid, id]);
  if (!v) return <Page><h1 className="text-2xl">{t("This page doesn't exist")}</h1></Page>;
  const carrying = mine.some((d) => ["to_dropoff", "arrived"].includes(d.status));
  const done = state.drops.filter((d) => d.volunteer_id === id && d.status === "delivered").reduce((n, d) => n + (d.received_meals ?? 0), 0);
  return (
    <Page>
      <header><h1 className="text-3xl">{t("Hello, {who}", { who: server(v.name) })}</h1><p className="leading-snug">{t("{vehicle} for {n} meals.", { vehicle: server(v.vehicle), n: v.capacity })} {done ? t("You delivered {n} meals today.", { n: done }) : ""}</p></header>
      {v.status !== "available" && <Card paper="#fae3df"><p className="text-lg font-semibold">{v.status === "broken" ? t("Your vehicle is marked as broken down.") : t("You are marked as unavailable.")}</p><p className="mb-3">{t("The agent is finding someone else.")}</p><button className="btn btn-leaf w-full" onClick={() => act(`/volunteer/${id}/back`)}>{t("I'm available again")}</button></Card>}
      {mine.map((d) => <Trip key={d.id} d={d} code={codes[d.id]} />)}
      {v.status === "available" && !mine.length && <Card><p className="text-lg font-semibold">{t("Nothing to collect right now")}</p><p>{t("Keep this page open. A request appears here when food needs a driver.")}</p></Card>}
      {v.status === "available" && mine.some((d) => d.volunteer_reply === "yes") && (carrying
        ? <button className="btn btn-stop w-full text-lg" onClick={() => act(`/volunteer/${id}/breakdown`)}>{t("My vehicle broke down")}</button>
        : <button className="btn btn-stop w-full text-lg" onClick={() => act(`/volunteer/${id}/cancel`)}>{t("I can't make it")}</button>)}
      <p className="text-sm text-ink-soft">{t("Your position on the map is simulated for this demo.")}</p>
    </Page>
  );
}

function Trip({ d, code }: { d: Drop; code?: string }) {
  const { state, sid, act } = useRescue();
  const r = byId(state.recipients, d.recipient_id)!;
  const donation = byId(state.donations, d.donation_id)!;
  const donor = byId(state.donors, donation.donor_id)!;
  const from = d.in_vehicle ? t("Already in your vehicle") : byId(state.lots, d.lot_id)?.place === "roadside" ? t("Broken-down vehicle on the route") : `${server(donor.name)}, ${server(donor.area)}`;
  if (d.status === "asking" && d.volunteer_reply === "pending") {
    return (
      <Card paper="#f2fbc6">
        <h2 className="text-2xl">{t("Can you take {n} meals?", { n: d.meals })}</h2>
        <dl className="my-3 grid grid-cols-[5rem_1fr] gap-y-1 leading-snug"><dt className="text-ink-soft">{t("Food")}</dt><dd>{server(donation.item)}</dd><dt className="text-ink-soft">{t("Collect")}</dt><dd>{from}</dd><dt className="text-ink-soft">{t("Deliver")}</dt><dd>{server(r.name)}</dd><dt className="text-ink-soft">{t("Arrive")}</dt><dd className="figures">{time(d.eta)}</dd></dl>
        <div className="grid grid-cols-2 gap-2"><button className="btn btn-leaf text-lg" onClick={() => act(`/drops/${d.id}/reply/volunteer`, { yes: true })}>{t("Yes, I'll go")}</button><button className="btn btn-stop text-lg" onClick={() => act(`/drops/${d.id}/reply/volunteer`, { yes: false })}>{t("No, I can't")}</button></div>
      </Card>
    );
  }
  const show = ["to_dropoff", "arrived"].includes(d.status) && code;
  return (
    <Card>
      <h2 className="text-2xl">{t("{n} meals to {place}", { n: d.meals, place: server(r.area) })}</h2>
      <p className="mt-1 text-lg leading-snug">{statusText(state, d)}. {d.status !== "arrived" && t("Due {time}. Hand over by {limit}.", { time: time(d.eta), limit: time(donation.deadline) })}</p>
      {!show && <><p className="mt-3 font-semibold">{t("Before you load")}</p><ul className="list-disc pl-5 leading-snug"><li>{t("Wash your hands and wear clean clothes")}</li><li>{t("Take covered containers only, and keep them off the floor")}</li><li>{t("Put the temperature probe in the box and close it")}</li></ul></>}
      {show && <div className="mt-3 flex items-center gap-4"><Qr text={`${location.origin}/r/${sid}/box/${code}`} size={150} label={t("Scan the QR code")} /><div><p className="leading-snug">{t("Show this at the shelter. They scan it, or type:")}</p><p className="narrow text-3xl font-medium tracking-wide">{code}</p></div></div>}
    </Card>
  );
}

export function ShelterPhone({ id }: { id: string }) {
  const { state, sid, act } = useRescue();
  usePresence(sid, "recipient", id);
  const search = new URLSearchParams(useSearch());
  const r = byId(state.recipients, id);
  const [room, setRoom] = useState<string | null>(null);
  useNudge(state.asks.filter((a) => a.recipient_id === id && a.reply === "pending").length + state.drops.filter((d) => d.recipient_id === id && d.status === "asking" && d.recipient_reply === "pending").length);
  if (!r) return <Page><h1 className="text-2xl">{t("This page doesn't exist")}</h1></Page>;
  const mine = state.drops.filter((d) => d.recipient_id === id && isActive(d));
  const asks = state.asks.filter((a) => a.recipient_id === id && a.reply === "pending");
  const coming = mine.filter((d) => d.status !== "asking");
  return (
    <Page>
      <header><h1 className="text-3xl">{server(r.name)}</h1><p className="leading-snug">{r.received ? `${t("{n} received", { n: r.received })}. ` : ""}{t("Room for {n} more", { n: r.room })}.</p></header>
      {!r.open && <Card paper="#fae3df"><p className="mb-3 text-lg font-semibold">{t("Closed: {why}.", { why: server(r.closed_reason) })}</p><button className="btn btn-leaf w-full" onClick={() => act(`/recipient/${id}/set`, { open: true })}>{t("Open for food again")}</button></Card>}
      {asks.map((a) => <AskCard key={a.id} title={t("Can you make room for {n} more meals?", { n: a.meals })} max={a.meals} yes={(n) => act(`/asks/${a.id}/reply`, { yes: true, meals: n })} no={() => act(`/asks/${a.id}/reply`, { yes: false })} />)}
      {mine.filter((d) => d.status === "asking" && d.recipient_reply === "pending").map((d) => {
        const food = byId(state.donations, d.donation_id)!;
        return <AskCard key={d.id} title={t("Can you take {n} meals?", { n: d.meals })} note={`${server(food.item)}, ${food.veg ? t("Vegetarian") : t("Non-vegetarian")}. ${t("Contains")}: ${server(food.allergens.join(", ")) || t("None declared")}. ${t("Arrive")}: ${time(d.eta)}.`} max={d.meals}
          yes={(n) => act(`/drops/${d.id}/reply/recipient`, { yes: true, meals: n })} no={() => act(`/drops/${d.id}/reply/recipient`, { yes: false })} />;
      })}
      {coming.map((d) => <Card key={d.id}><h2 className="text-xl">{t("{n} with {who}", { n: d.meals, who: server(byId(state.volunteers, d.volunteer_id)!.name) })}</h2><p className="text-lg">{statusText(state, d)}{d.status !== "arrived" && <>. <b className="figures">{t("Due {time}", { time: time(d.eta) })}</b></>}</p>
        {byId(state.lots, d.lot_id)?.probe_fault && <p className="mt-1 font-semibold text-kumkum">{t("The probe failed. Measure the food yourself when it arrives.")}</p>}</Card>)}
      {(coming.length > 0 || search.get("code")) && <Receive id={id} code={search.get("code") ?? ""} />}
      {r.open && !mine.length && !asks.length && <Card><p className="text-lg font-semibold">{t("No food on the way")}</p><p>{t("Requests appear here when a donation matches your kitchen.")}</p></Card>}
      {r.open && (
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); act(`/recipient/${id}/set`, { capacity: Number(room ?? r.capacity) }).then((ok) => ok && setRoom(null)); }}>
          <label className="font-semibold" htmlFor="room">{t("Meals you can serve today")}</label>
          <div className="flex gap-2"><input id="room" className="field" type="number" min={0} max={2000} value={room ?? r.capacity} onChange={(e) => setRoom(e.target.value)} /><button className="btn btn-plain" disabled={room === null || room === ""}>{t("Save")}</button></div>
          <button type="button" className="btn btn-stop mt-2" onClick={() => act(`/recipient/${id}/set`, { open: false })}>{t("Close for today")}</button>
        </form>
      )}
    </Page>
  );
}

function AskCard({ title, note, max, yes, no }: { title: string; note?: string; max: number; yes: (n: number) => void; no: () => void }) {
  const [n, setN] = useState(String(max));
  const value = Math.min(max, Math.max(0, Number(n) || 0));
  return (
    <Card paper="#f2fbc6">
      <h2 className="text-2xl">{title}</h2>{note && <p className="mt-1 leading-snug">{note}</p>}
      <label className="mt-3 mb-3 flex items-center gap-3 font-semibold">{t("We can take")} <input className="field w-28" type="number" min={1} max={max} value={n} onChange={(e) => setN(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-2"><button className="btn btn-leaf text-lg" disabled={!value} onClick={() => yes(value)}>{t("Yes, {n}", { n: value })}</button><button className="btn btn-stop text-lg" onClick={no}>{t("No")}</button></div>
    </Card>
  );
}

function Receive({ id, code: first }: { id: string; code: string }) {
  const { state, sid, say } = useRescue();
  const [code, setCode] = useState(first);
  const [meals, setMeals] = useState("");
  const [temp, setTemp] = useState("");
  const [scan, setScan] = useState(false);
  const [bad, setBad] = useState("");
  const here = state.drops.filter((d) => d.recipient_id === id && d.status === "arrived");
  const expected = here[0]?.meals;
  const found = useCallback((text: string) => { setCode(text.split("/").pop() ?? text); setScan(false); }, []);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBad("");
    try {
      const r = await call<{ meals: number }>(`/api/s/${sid}/recipient/${id}/receive`, { code, meals: Number(meals || expected), temp_c: temp === "" ? null : Number(temp) });
      play("bell"); navigator.vibrate?.(140);
      say(t("{n} meals confirmed", { n: r.meals })); setCode(""); setMeals(""); setTemp("");
    } catch (err) { setBad(server((err as Error).message)); }
  };
  return (
    <form onSubmit={send} className="grid gap-3 rounded-lg bg-white p-4">
      <h2 className="text-xl">{t("Confirm a delivery")}</h2>
      {scan ? <Scanner onFound={found} onClose={(m) => { setScan(false); if (m) say(m); }} /> : <button type="button" className="btn btn-main text-lg" onClick={() => setScan(true)}>{t("Scan the QR code")}</button>}
      <label className="font-semibold">{t("Or type the code")}<input className="field mt-1 font-normal uppercase" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" required /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="font-semibold">{t("Meals received")}<input className="field mt-1 font-normal" type="number" min={0} value={meals} placeholder={expected ? String(expected) : ""} onChange={(e) => setMeals(e.target.value)} required={!expected} /></label>
        <label className="font-semibold">{t("Temperature, °C")}<input className="field mt-1 font-normal" type="number" step="0.1" value={temp} placeholder={t("From probe")} onChange={(e) => setTemp(e.target.value)} /></label>
      </div>
      {bad && <p role="alert" className="font-semibold text-kumkum">{bad}</p>}
      <button className="btn btn-leaf text-lg">{t("Confirm delivery")}</button>
    </form>
  );
}

function Scanner({ onFound, onClose }: { onFound: (text: string) => void; onClose: (message?: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    let stream: MediaStream | undefined, frame = 0, stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const look = () => {
      const v = video.current;
      if (stopped || !v) return;
      if (v.readyState >= 2 && v.videoWidth) {
        canvas.width = 480; canvas.height = Math.round((480 * v.videoHeight) / v.videoWidth);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
        if (hit?.data) { onFound(hit.data); return; }
      }
      frame = window.setTimeout(look, 120);
    };
    (navigator.mediaDevices?.getUserMedia({ video: { facingMode: "environment" } }) ?? Promise.reject())
      .then((s) => { if (stopped) { s.getTracks().forEach((t) => t.stop()); return; } stream = s; video.current!.srcObject = s; video.current!.play(); look(); })
      .catch(() => !stopped && close.current(t("The camera isn't available. Type the code instead.")));
    return () => { stopped = true; window.clearTimeout(frame); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onFound]);
  return <div className="grid gap-2"><video ref={video} playsInline muted className="aspect-square w-full rounded bg-ink object-cover" aria-label={t("Scan the QR code")} /><button type="button" className="btn btn-plain" onClick={() => onClose()}>{t("Stop scanning")}</button></div>;
}

/** Where a box's QR code leads when scanned with an ordinary camera app. */
export function Box({ token }: { token: string }) {
  const { sid } = useRescue();
  const [, go] = useLocation();
  const [bad, setBad] = useState("");
  useEffect(() => {
    call<{ recipient_id: string; donation_id: string; status: string }>(`/api/s/${sid}/box/${token}`)
      .then((b) => go(isOpen(b.status) ? `/r/${sid}/shelter/${b.recipient_id}?code=${token}` : `/r/${sid}/passport/${b.donation_id}`, { replace: true }))
      .catch((e) => setBad(server(e.message)));
  }, [sid, token, go]);
  return <Page><h1 className="text-2xl">{bad || t("This takes a moment.")}</h1></Page>;
}
const isOpen = (s: string) => s !== "delivered" && s !== "cancelled";
