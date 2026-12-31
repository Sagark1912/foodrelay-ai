import { motion } from "motion/react";
import { useState } from "react";
import { Link } from "wouter";
import { Checks } from "../components/SignOff";
import { LanguagePicker, language, server, speechCode, t, useLanguage } from "../i18n";
import { call, useRescue } from "../lib/api";
import { byId, time } from "../lib/format";
import { speak, useSpeech } from "../lib/speech";
import type { Donation } from "../lib/types";

interface Draft { item?: string; meals?: number; veg?: boolean; prepared_at?: number; storage?: string; temp_c?: number; unserved?: boolean; packed?: boolean; away_from_waste?: boolean; allergens?: string[] }
interface Answer { draft: Draft; missing: string[]; asking: string; question: string; by: "model" | "rules"; model: string; provider: string }

const ask = (field: string) => ({
  item: t("What food is it?"), meals: t("About how many meals are left?"), veg: t("Is it vegetarian?"), prepared_at: t("What time was it cooked?"), storage: t("Is it being kept hot, in a fridge, or at room temperature?"),
  temp_c: t("What temperature is it now? Use a food thermometer."), unserved: t("Was it kept apart from the food served to guests?"), packed: t("Is it in clean, covered containers?"), away_from_waste: t("Is it stored away from waste?"),
  allergens: t("Does it contain nuts, milk, gluten, egg or soy?"), done: t("That's everything. Check the answers, then send it for the safety sign-off."),
}[field] ?? t("What food do you have, and how many meals?"));
const ALLERGENS = ["nuts", "milk", "gluten", "egg", "soy"];
const clock = (m?: number) => (m == null ? "" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m) % 60).padStart(2, "0")}`);
const minutes = (t: string) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : undefined);

function YesNo({ label, value, set }: { label: string; value?: boolean; set: (v: boolean) => void }) {
  return (
    <div role="group" aria-label={label} className="flex items-center justify-between gap-3 py-1.5"><span className="leading-snug font-semibold">{label}</span>
      <span className="flex shrink-0 gap-1">{[true, false].map((v) => <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => set(v)} className={`min-h-10 rounded-md px-3.5 pt-1 font-semibold ${value === v ? (v ? "bg-leaf text-white" : "bg-kumkum text-white") : "bg-steel-light"}`}>{v ? t("Yes") : t("No")}</button>)}</span>
    </div>
  );
}

export function Donate() {
  const { state, sid, say } = useRescue();
  const [donor, setDonor] = useState("canteen");
  const [draft, setDraft] = useState<Draft>({});
  const [asking, setAsking] = useState("");
  const [question, setQuestion] = useState("");
  useLanguage();
  const [text, setText] = useState("");
  const [heard, setHeard] = useState(""), [reader, setReader] = useState("");
  const [busy, setBusy] = useState(false);
  const [aloud, setAloud] = useState(true);
  const [sent, setSent] = useState<string | null>(null), [unfinished, setUnfinished] = useState<string | null>(null);
  const set = (part: Draft) => setDraft((d) => ({ ...d, ...part }));

  const tell = async (words: string, spoken = false) => {
    if (!words.trim() || busy) return;
    setBusy(true); setHeard(words); setText("");
    try {
      const a = await call<Answer>(`/api/s/${sid}/intake`, { text: words, language: language(), draft, asking });
      setReader(a.by === "rules" ? "" : `${a.provider === "adaption" ? "Adaption " : ""}${a.model.split("/").pop()}`);
      setDraft(a.draft); setAsking(a.asking); setQuestion(a.asking || "done");
      if (spoken && aloud) speak(ask(a.asking || "done"), speechCode());
    } catch (e) { say((e as Error).message); }
    setBusy(false);
  };
  const speech = useSpeech(sid, speechCode(), (heard) => tell(heard, true), say);
  const ready = !!draft.item && !!draft.meals;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const d = await call<Donation>(`/api/s/${sid}/donations`, { ...draft, donor_id: donor, replaces: unfinished });
      setSent(d.id); setUnfinished(d.status === "needs_info" ? d.id : null);
    } catch (err) { say((err as Error).message); }
    setBusy(false);
  };

  const mine = byId(state.donations, sent);
  if (mine) {
    const head = { needs_info: t("Some answers are missing"), awaiting_signoff: t("Checks passed. Waiting for the supervisor"), approved: t("Signed off. The agent is on it"), blocked: t("This food can't go to people"), closed: t("This rescue is finished") }[mine.status];
    return (
      <main className="grid max-w-2xl gap-4 pb-6">
        <h2 className="text-3xl">{head}</h2>
        <p className="text-lg leading-snug">{t("{n} meals", { n: mine.meals })}, {server(mine.item)}, {mine.id}. {mine.status === "blocked" && t("The agent sends it to composting or biogas, never to animals.")}</p>
        {mine.report && <div className="rounded-xl bg-white p-4"><Checks checks={mine.report.checks} /></div>}
        <div className="flex flex-wrap gap-2">
          <Link href={`/r/${sid}`} className="btn btn-main">{mine.status === "awaiting_signoff" ? t("Go to mission control to sign off") : t("Watch in mission control")}</Link>
          <Link href={`/r/${sid}/passport/${mine.id}`} className="btn btn-plain">{t("Food passport")}</Link>
          <button className="btn btn-plain" onClick={() => { setSent(null); if (mine.status !== "needs_info") { setDraft({}); setAsking(""); setQuestion(""); setHeard(""); } }}>{mine.status === "needs_info" ? t("Fill in the gaps") : t("Donate more food")}</button>
        </div>
      </main>
    );
  }
  return (
    <main className="grid items-start gap-2.5 pb-6 md:grid-cols-[1fr_1.05fr]">
      <section className="on-leaf grid content-start gap-4 self-start rounded-xl bg-ink p-5 text-white">
        <LanguagePicker dark className="justify-self-start" />
        <div aria-live="polite"><motion.h1 key={question + language()} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="text-3xl leading-tight">{ask(question)}</motion.h1></div>
        <div className="relative grid">{speech.listening && [0, 1, 2].map((i) => <motion.span key={i} aria-hidden="true" className="absolute inset-0 rounded-md bg-turmeric" initial={{ scale: 1, opacity: .45 }} animate={{ scaleX: 1.09, scaleY: 1.7, opacity: 0 }} transition={{ duration: 1.7, delay: i * .55, repeat: Infinity, ease: "easeOut" }} />)}<button onClick={speech.toggle} disabled={!speech.supported || busy} className={`btn relative min-h-16 text-xl ${speech.listening ? "bg-white text-kumkum" : "btn-main"}`}>
          <svg width="22" height="26" viewBox="0 0 22 26" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><rect x="7" y="2" width="8" height="13" rx="4" fill={speech.listening ? "currentColor" : "none"} /><path d="M2.5 11.5a8.5 8.5 0 0 0 17 0M11 20v4" /></svg>
          {speech.listening ? t("Listening. Tap to finish") : t("Speak")}
        </button></div>
        {(speech.partial || heard) && <p className="leading-snug">{t("You said:")} “{speech.partial || heard}”</p>}
        {reader && !speech.partial && <p className="text-sm text-white/80">{t("Read by {name}", { name: reader })}</p>}
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); tell(text); }}>
          <label htmlFor="say" className="font-semibold">{t("Or type it")}</label>
          <div className="flex gap-2"><input id="say" className="field text-ink" value={text} onChange={(e) => setText(e.target.value)} placeholder={asking ? "" : t("150 plates of vegetable pulao, cooked at 1 pm")} maxLength={600} /><button className="btn btn-main" disabled={busy || !text.trim()}>{busy ? t("Reading") : t("Add")}</button></div>
        </form>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-turmeric" checked={aloud} onChange={(e) => setAloud(e.target.checked)} />{t("Read questions aloud after I speak")}</label>
      </section>

      <form onSubmit={send} className="ticket"><div className="ticket-paper grid gap-2.5 px-5 pt-5 pb-8">
        <h2 className="text-2xl">{t("Check before you send")}</h2>
        <label className="font-semibold">{t("Donor")}<select className="field mt-1 font-normal" value={donor} onChange={(e) => setDonor(e.target.value)}>{state.donors.map((d) => <option key={d.id} value={d.id}>{server(d.name)}, {server(d.area)}</option>)}</select></label>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <label className="font-semibold">{t("Food")}<input className="field mt-1 font-normal" value={draft.item ?? ""} onChange={(e) => set({ item: e.target.value })} maxLength={60} /></label>
          <label className="font-semibold">{t("Meals")}<input className="field mt-1 font-normal" type="number" min={1} max={2000} value={draft.meals ?? ""} onChange={(e) => set({ meals: e.target.value ? Number(e.target.value) : undefined })} /></label>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <label className="font-semibold">{t("Cooked at")}<input className="field mt-1 font-normal" type="time" value={clock(draft.prepared_at)} onChange={(e) => set({ prepared_at: minutes(e.target.value) })} /></label>
          <label className="font-semibold">{t("Kept")}<select className="field mt-1 font-normal" value={draft.storage ?? ""} onChange={(e) => set({ storage: e.target.value || undefined })}><option value="">{t("Choose")}</option><option value="hot">{t("Hot")}</option><option value="chilled">{t("In a fridge")}</option><option value="ambient">{t("Outside")}</option></select></label>
          <label className="font-semibold">{t("Now, °C")}<input className="field mt-1 font-normal" type="number" step="0.1" value={draft.temp_c ?? ""} onChange={(e) => set({ temp_c: e.target.value ? Number(e.target.value) : undefined })} /></label>
        </div>
        <div className="dash mt-1 grid pt-1.5">
          <YesNo label={t("Vegetarian")} value={draft.veg} set={(veg) => set({ veg })} />
          <YesNo label={t("Kept apart from food served to guests")} value={draft.unserved} set={(unserved) => set({ unserved })} />
          <YesNo label={t("In clean, covered containers")} value={draft.packed} set={(packed) => set({ packed })} />
          <YesNo label={t("Stored away from waste")} value={draft.away_from_waste} set={(away_from_waste) => set({ away_from_waste })} />
        </div>
        <div role="group" aria-labelledby="contains" className="dash pt-2.5"><p id="contains" className="mb-1.5 font-semibold">{t("Contains")}</p>
          <div className="flex flex-wrap gap-1.5">
            {ALLERGENS.map((a) => { const on = draft.allergens?.includes(a) ?? false; return <button key={a} type="button" aria-pressed={on} onClick={() => set({ allergens: on ? draft.allergens!.filter((x) => x !== a) : [...(draft.allergens ?? []), a] })} className={`min-h-10 rounded-md px-3 pt-1 font-semibold ${on ? "bg-turmeric" : "bg-steel-light"}`}>{server(a[0].toUpperCase() + a.slice(1))}</button>; })}
            <button type="button" aria-pressed={draft.allergens?.length === 0} onClick={() => set({ allergens: [] })} className={`min-h-10 rounded-md px-3 pt-1 font-semibold ${draft.allergens?.length === 0 ? "bg-leaf text-white" : "bg-steel-light"}`}>{t("None of these")}</button>
          </div>
        </div>
        <p className="mt-1 text-sm leading-snug text-ink-soft">{t("The demo clock says {time}. A photo can't show that food is safe, so none is asked for.", { time: time(state.clock) })}</p>
        <button className="btn btn-leaf text-lg" disabled={!ready || busy}>{t("Send for the safety check")}</button>
      </div></form>
    </main>
  );
}
