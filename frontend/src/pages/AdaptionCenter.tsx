import { useCallback, useEffect, useState } from "react";
import { Icon, Tile, type IconName } from "../components/Icons";
import { language, server, t } from "../i18n";
import { call, useRescue } from "../lib/api";
import { time } from "../lib/format";

interface Totals { requests: number; ok: number; failed: number; tokens_in: number | null; tokens_out: number | null; median_ms: number | null; last_ok: number | null; by_purpose: Record<string, number>; decisions: number; overrides: number }
interface Measured { fields_right: number; fields_total: number; meals_delivered: number; meals_total: number; violations: number }
interface Status { configured: boolean; ready: boolean; model: string; error: string; stack: string; dataset: string; now_deciding: string; totals: Totals; evaluation: { cases?: number; rules?: Measured; adaption?: Measured } }
interface Ask { id: number; at: number; provider: string; model: string; purpose: string; ok: number; ms: number; tokens_in: number | null; tokens_out: number | null; response_id: string; error: string }

const seconds = (ms: number | null) => (ms == null ? "–" : `${(ms / 1000).toFixed(1)} s`);
const when = (at: number) => new Date(at * 1000).toLocaleString(`${language()}-IN-u-nu-latn`, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const who = (p: string) => (p === "adaption" ? "Adaption" : p === "rules" ? t("Backup rules") : p[0].toUpperCase() + p.slice(1));

/** Proof that the AI is really used: only numbers recorded from real requests, and whose they were. */
export function AdaptionCenter() {
  const { state, say } = useRescue();
  const [s, setS] = useState<Status | null>(null), [asks, setAsks] = useState<Ask[]>([]), [busy, setBusy] = useState(false);
  const load = useCallback(() => { call<Status>("/api/adaption/status").then(setS).catch(() => undefined); call<{ requests: Ask[] }>("/api/adaption/activity").then((a) => setAsks(a.requests)).catch(() => undefined); }, []);
  useEffect(() => { load(); const k = window.setInterval(load, 5000); return () => window.clearInterval(k); }, [load, state.runs.length]);
  if (!s) return <main className="p-2 text-lg" role="status">{t("This takes a moment.")}</main>;
  const purpose: Record<string, string> = { donation: t("Donations read"), plan: t("Rescues planned"), replan: t("Rescues replanned"), check: t("Connection tests") };
  const test = async () => {
    setBusy(true);
    try { const r = await call<{ ok: boolean; error: string }>("/api/adaption/check", {}); say(r.ok ? t("Adaption answered.") : t("Adaption didn't answer: {why}", { why: r.error })); } catch (e) { say((e as Error).message); }
    setBusy(false); load();
  };
  const n = s.totals, cards: [IconName, string, string][] = [["spark", t("Requests answered"), `${n.ok}`], ["again", t("Failed requests"), `${n.failed}`], ["time", t("Typical response time"), seconds(n.median_ms)],
    ["prevent", t("Tokens used"), n.tokens_in == null ? "–" : ((n.tokens_in ?? 0) + (n.tokens_out ?? 0)).toLocaleString("en-IN")]];
  const steps = [...state.runs].reverse().flatMap((r) => r.steps.map((x) => ({ r, x }))).slice(0, 14), e = s.evaluation;
  const measured = [["rules", e.rules], ["adaption", e.adaption]].filter((x): x is [string, Measured] => !!x[1]);
  return (
    <main className="grid gap-2.5 pb-6">
      <section className={`flex flex-wrap items-center justify-between gap-4 rounded-xl p-5 ${s.configured ? "bg-turmeric" : "bg-steel-light"}`}>
        <div className="flex items-start gap-3"><Tile name="brain" /><div>
          <h2 className="text-2xl">{s.configured ? t("Adaption makes this app's AI decisions") : t("Adaption is not connected yet")}</h2>
          <p className="mt-1 max-w-[62ch] leading-snug">{s.configured ? `${t("Model")}: ${s.stack ? `stack/${s.stack.replace(/^stack\//, "")}` : s.model}. ${n.last_ok ? `${t("Last answer")}: ${when(n.last_ok)}.` : ""} ${s.error ? t("Adaption didn't answer: {why}", { why: s.error }) : ""}` : t("Making the decisions now: {name}.", { name: who(s.now_deciding) })}</p>
          {s.configured && !s.ready && <p className="mt-1 font-medium text-kumkum">{t("The AI service is unavailable, so backup rules are deciding.")}</p>}</div></div>
        {s.configured && <button className="btn btn-main" disabled={busy} onClick={test}><Icon name="play" size={18} />{t("Send a test request")}</button>}
      </section>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{cards.map(([icon, label, value]) => <section key={label} className="rounded-xl bg-steel-light p-4"><div className="flex items-center gap-2.5"><Tile name={icon} /><h2 className="text-base leading-tight">{label}</h2></div><p className="figure figures mt-4 text-[2.4rem] leading-none">{value}</p></section>)}</div>
      <div className="grid items-start gap-2.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="overflow-x-auto rounded-xl bg-steel-light p-4">
          <h2 className="px-1 text-xl">{t("Recent AI requests")}</h2>
          {asks.length === 0 ? <p className="px-1 py-6 text-ink-soft">{t("No AI requests yet.")}</p> : (
            <table className="figures mt-2 w-full min-w-[34rem] border-separate border-spacing-y-1 text-left text-sm"><tbody>{asks.map((a) => (
              <tr key={a.id} className="bg-white [&>td]:px-3 [&>td]:py-2 [&>td:first-child]:rounded-l-md [&>td:last-child]:rounded-r-md">
                <td className="whitespace-nowrap text-ink-soft">{when(a.at)}</td><td><b className="font-medium">{who(a.provider)}</b> {a.model.split("/").pop()}</td><td>{purpose[a.purpose] ?? a.purpose}</td>
                <td className={a.ok ? "" : "font-medium text-kumkum"}>{a.ok ? seconds(a.ms) : `${t("Failed")}: ${a.error}`}</td><td className="text-ink-soft" title={a.response_id}>{a.response_id.slice(-8)}</td>
              </tr>))}</tbody></table>)}
          <p className="mt-3 px-1 text-sm leading-snug text-ink-soft">{t("These numbers come from real requests on this server. Prompts, answers and names are never stored here.")}</p>
        </section>
        <div className="grid gap-2.5">
          <section className="rounded-xl bg-steel-light p-4"><dl className="figures grid gap-2">{[[purpose.donation, n.by_purpose.donation], [purpose.plan, n.by_purpose.plan], [purpose.replan, n.by_purpose.replan], [t("Plans changed by people"), `${n.overrides} / ${n.decisions}`]].map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-3"><dt>{k}</dt><dd className="figure text-2xl">{v}</dd></div>)}</dl></section>
          <section className="rounded-xl bg-steel-light p-4"><h2 className="text-xl">{t("Evaluation")}</h2>
            {measured.length > 0 && <table className="figures mt-2 w-full text-left text-sm"><thead><tr><td />{measured.map(([k]) => <th key={k} className="pb-1 font-medium">{who(k)}</th>)}</tr></thead><tbody>{([[t("Fields read correctly"), (m) => `${m.fields_right} / ${m.fields_total}`], [t("Meals served"), (m) => `${m.meals_delivered} / ${m.meals_total}`], [t("Late or overfilled deliveries"), (m) => `${m.violations}`]] as [string, (m: Measured) => string][]).map(([k, f]) => <tr key={k}><td className="py-1 pr-2 leading-snug">{k}</td>{measured.map(([p, m]) => <td key={p}>{f(m)}</td>)}</tr>)}</tbody></table>}
            {!e.adaption && <p className="mt-2 text-sm leading-snug text-ink-soft">{t("Adaption hasn't been evaluated yet.")}</p>}</section>
        </div>
      </div>
      <section className="rounded-xl bg-steel-light p-4"><h2 className="px-1 text-xl">{t("What the agent did in this rescue")}</h2>
        {steps.length === 0 ? <p className="px-1 py-4 text-ink-soft">{t("Nothing yet.")}</p> : <ol className="mt-2 grid gap-1">{steps.map(({ r, x }, i) => <li key={`${r.id}-${i}`} className="grid grid-cols-[4.6rem_7rem_1fr] gap-2 rounded-md bg-white px-3 py-2 text-sm leading-snug"><span className="figures text-ink-soft">{time(r.at)}</span><span className={x.ok ? "" : "text-kumkum"}>{x.by === "rules" ? t("Backup rules") : who(r.provider || "AI")}</span><span>{(x.ok || language() === "en" ? server(x.say) : t("The rules refused this step, so the agent looked for another way.")).split("\n").join(". ")}</span></li>)}</ol>}
      </section>
    </main>
  );
}
