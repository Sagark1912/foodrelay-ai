import { useSyncExternalStore } from "react";
import english from "./en.txt?raw";

/** Every language uses numbered lines that match en.txt, so a translator only ever edits a plain text file. */
export const LANGUAGES = [
  { code: "en", name: "English", speech: "en-IN" }, { code: "hi", name: "हिन्दी", speech: "hi-IN" }, { code: "kn", name: "ಕನ್ನಡ", speech: "kn-IN" }, { code: "ta", name: "தமிழ்", speech: "ta-IN" },
  { code: "te", name: "తెలుగు", speech: "te-IN" }, { code: "ml", name: "മലയാളം", speech: "ml-IN" }, { code: "mr", name: "मराठी", speech: "mr-IN" }, { code: "bn", name: "বাংলা", speech: "bn-IN" },
] as const;
export type Lang = (typeof LANGUAGES)[number]["code"];
type Gaps = Record<string, string | number>;

const files = import.meta.glob<string>("./{hi,kn,ta,te,ml,mr,bn}.txt", { query: "?raw", import: "default" });
function lines(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const row of text.split(/\r?\n/)) { const at = row.indexOf("|"); if (at > 0) out.set(row.slice(0, at).trim(), row.slice(at + 1)); }
  return out;
}
const source = lines(english), number = new Map([...source].map(([n, s]) => [s.toLowerCase(), n]));

let lang: Lang = "en", words = new Map<string, string>(), seen = new Map<string, string>();
const listeners = new Set<() => void>();
const known = (c: string | null | undefined): Lang | undefined => LANGUAGES.find((l) => l.code === c?.slice(0, 2).toLowerCase())?.code;

export async function setLanguage(next: Lang, remember = true): Promise<void> {
  let table = new Map<string, string>();
  try { if (next !== "en") table = lines(await files[`./${next}.txt`]()); } catch { return; } // offline: keep the language we have
  lang = next; words = table; seen = new Map();
  document.documentElement.lang = next;
  if (remember) { try { localStorage.setItem("foodrelay-language", next); } catch { /* private mode */ } }
  listeners.forEach((f) => f());
}
/** A link can carry ?lang=kn; otherwise the last choice, otherwise the device's own language. */
export async function startLanguage(): Promise<void> {
  let saved: string | null = null;
  try { saved = localStorage.getItem("foodrelay-language"); } catch { /* private mode */ }
  const first = known(new URLSearchParams(location.search).get("lang")) ?? known(saved) ?? navigator.languages.map(known).find(Boolean) ?? "en";
  await setLanguage(first, false);
}
export const language = (): Lang => lang;
export const speechCode = (): string => LANGUAGES.find((l) => l.code === lang)!.speech;
export function useLanguage(): Lang {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => lang);
}

/** English only: "1 day", not "1 days", and no capital for a dish or vehicle in the middle of a sentence. */
const tidy = (text: string) => text.replace(/(?<![\d.])\b1(\*\*)? ((?:more |temperature |later |past )?)(people|days|meals|readings|things|minutes|seconds|shelters|plans|guests|events|problems|deliveries)\b/g, (_, bold = "", mid, w) => `1${bold} ${mid}${w === "people" ? "person" : w === "deliveries" ? "delivery" : w.slice(0, -1)}`);
const fill = (text: string, gaps?: Gaps) => {
  if (!gaps) return text;
  const out = text.replace(/\{(\w+)\}/g, (all, k, at) => (!(k in gaps) ? all : lang === "en" && at > 0 && ["item", "what", "vehicle"].includes(k) ? String(gaps[k]).toLowerCase() : String(gaps[k])));
  return lang === "en" ? tidy(out) : out;
};
/** A word that follows another, as in "Ravi, van". */
export const after = (text: string) => (lang === "en" ? server(text).toLowerCase() : server(text));
/** The page's own words. */
export function t(text: string, gaps?: Gaps): string {
  return fill(lang === "en" ? text : words.get(number.get(text.toLowerCase()) ?? "") ?? text, gaps);
}
/** The same, with **bold** parts. */
export function T({ k, ...gaps }: { k: string } & Gaps) {
  return <>{t(k, gaps).split("**").map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}</>;
}

const TIME = String.raw`\d{1,2}:\d{2} [ap]m(?: tomorrow)?`;
const gap = (k: string) => (["n", "k", "total", "short", "low", "high", "t"].includes(k) ? String.raw`(-?[\d.,]+)` : ["time", "limit"].includes(k) ? `(${TIME})` : k === "id" ? String.raw`([A-Z]+-?\d+)` : "(.+?)");
const templates = [...source.values()].filter((s) => s.includes("{")).map((s) => {
  const names: string[] = [];
  const body = s.replace(/\*\*/g, "").split(/\{(\w+)\}/).map((p, i) => { if (i % 2) { names.push(p); return gap(p); } return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("");
  return { s, names, find: new RegExp(`^${body}$`), size: s.replace(/\{\w+\}/g, "").length };
}).sort((a, b) => b.size - a.size);

export function clock(text: string): string {
  return text.replace(/(\d{1,2}):(\d{2}) ([ap]m)( tomorrow)?/g, (_, h, m, half, late) => {
    const s = new Date(2000, 0, 1, (Number(h) % 12) + (half === "pm" ? 12 : 0), Number(m)).toLocaleTimeString(lang === "en" ? "en-GB" : `${lang}-IN-u-nu-latn`, { hour: "numeric", minute: "2-digit", hour12: true });
    const plain = lang === "en" ? `${h}:${m} ${half}` : s;
    return late ? t("{time} tomorrow", { time: plain }) : plain;
  });
}
/** Sentences and names that the server wrote in English: find the sentence they were made from, then say it in this language. */
export function server(text: string | null | undefined): string {
  if (!text) return "";
  if (lang === "en") return tidy(text);
  const done = seen.get(text);
  if (done !== undefined) return done;
  const out = text.includes("\n") ? text.split("\n").map(server).join("\n") : work(text);
  if (seen.size > 4000) seen.clear();
  seen.set(text, out);
  return out;
}
function work(text: string): string {
  const whole = number.get(text.toLowerCase());
  if (whole) return words.get(whole) ?? text;
  if (new RegExp(`^${TIME}$`).test(text)) return clock(text);
  for (const p of templates) {
    const hit = p.find.exec(text);
    if (hit) return fill(words.get(number.get(p.s.toLowerCase())!)?.replace(/\*\*/g, "") ?? p.s, Object.fromEntries(p.names.map((k, i) => [k, server(hit[i + 1])])));
  }
  if (text.includes(", ")) return text.split(", ").map(server).join(", ");
  return clock(text);
}

export function LanguagePicker({ className = "", dark = false }: { className?: string; dark?: boolean }) {
  const now = useLanguage();
  return (
    <label className={`relative inline-flex items-center ${className}`}>
      <span className="sr-only">{t("Language")}</span>
      <svg className={`pointer-events-none absolute left-2.5 ${dark ? "text-white" : ""}`} width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10" cy="10" r="8" /><path d="M2 10h16M10 2c5 4.5 5 11.5 0 16M10 2c-5 4.5-5 11.5 0 16" /></svg>
      <select value={now} onChange={(e) => setLanguage(e.target.value as Lang)} className={`min-h-11 cursor-pointer appearance-none rounded-full py-1 pr-4 pl-9 font-medium ${dark ? "bg-white/12 text-white hover:bg-white/20 [&>option]:text-ink" : "bg-white hover:bg-steel-light"}`}>
        {LANGUAGES.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
      </select>
    </label>
  );
}
