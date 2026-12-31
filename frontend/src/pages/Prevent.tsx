import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { clock, language, server, T, t } from "../i18n";
import { call, useRescue } from "../lib/api";
import { byId } from "../lib/format";

interface Forecast { id: string; name: string; when: string; donor_id: string; guests: number; confirmed: number; expected: number; low: number; high: number; similar: { day: string; guests: number; surplus: number }[] }
interface Waste { donor_id: string; dish: string; kind: string; events: number; average_surplus: number; surplus_rate: number; cut_percent: number; checked_on: number; enough_food: number; meals_saved: number; recent: { day: string; cooked: number; surplus: number }[] }
interface Data { forecast: { events: Forecast[]; accuracy: { events: number; typical_error: number; average_error: number; in_range: number } }; waste: Waste[] }
const short = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(`${language()}-IN-u-nu-latn`, { day: "numeric", month: "short" });

function Ranges({ rows, act }: { rows: Forecast[]; act: (e: Forecast) => void }) {
  const { state } = useRescue();
  const max = Math.ceil(Math.max(...rows.map((r) => r.high)) / 50) * 50;
  const x = (n: number) => `${(n / max) * 100}%`;
  return (
    <ul className="grid gap-5">
      {rows.map((e) => {
        const ready = state.volunteers.filter((v) => v.standby_for === e.id);
        return (
          <li key={e.id} className="grid gap-x-6 gap-y-2 md:grid-cols-[14rem_1fr_13rem] md:items-center">
            <div className="leading-snug"><b className="text-lg">{server(e.name)}</b><br /><span className="text-ink-soft">{clock(e.when).split(", ").map(server).join(", ")}<br />{t("{n} guests, {k}% confirmed", { n: e.guests, k: Math.round(e.confirmed * 100) })}</span></div>
            <div tabIndex={0} role="img" className="group relative h-14" aria-label={`${t("{n} meals", { n: e.expected })} (${e.low}–${e.high})`}>
              <span className="absolute inset-x-0 top-9 h-px bg-steel-dark" />
              <motion.span initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: .6, ease: [.2, .8, .3, 1] }} className="absolute top-7 h-4 origin-left rounded-full bg-surplus" style={{ left: x(e.low), width: x(e.high - e.low) }} />
              <span className="absolute top-6 h-6 w-1 -translate-x-1/2 rounded bg-eaten" style={{ left: x(e.expected) }} />
              <span className="figures absolute top-0 -translate-x-1/2 text-lg font-bold" style={{ left: x(e.expected) }}>{e.expected}</span>
              <span className="figures absolute top-6.5 -translate-x-[calc(100%+4px)] bg-steel-light px-0.5 text-sm" style={{ left: x(e.low) }}>{e.low}</span>
              <span className="figures absolute top-6.5 translate-x-1 bg-steel-light px-0.5 text-sm" style={{ left: x(e.high) }}>{e.high}</span>
              <span role="tooltip" className="pointer-events-none absolute top-12 left-0 z-10 hidden w-72 rounded bg-ink px-3 pt-2 pb-1.5 text-sm leading-snug text-white group-hover:block group-focus:block">{t("Closest past events:")} {e.similar.map((s) => `${short(s.day)}: ${t("{n} left over", { n: s.surplus })}`).join("; ")}</span>
            </div>
            {ready.length ? <p className="leading-snug font-semibold text-leaf">{t("{who} on standby", { who: ready.map((v) => server(v.name)).join(", ") })}</p> : <button className="btn btn-leaf" onClick={() => act(e)}>{t("Put drivers on standby")}</button>}
          </li>
        );
      })}
    </ul>
  );
}

function Kitchen({ w }: { w: Waste }) {
  const { state } = useRescue();
  const [on, setOn] = useState<number | null>(null);
  const max = Math.max(...w.recent.map((r) => r.cooked));
  const last = w.recent[on ?? w.recent.length - 1];
  return (
    <article className="grid gap-4 mb-2.5 rounded-xl bg-steel-light p-5 md:grid-cols-[1fr_24rem]">
      <div className="max-w-[52ch]">
        <h3 className="text-2xl">{server(byId(state.donors, w.donor_id)!.name)}: {t("cook {n}% less {item}", { n: w.cut_percent, item: server(w.dish) })}</h3>
        <p className="mt-2 text-lg leading-snug"><T k="**{n}%** of what this kitchen cooks is left over, about {total} meals each time." n={w.surplus_rate} total={w.average_surplus} /></p>
        <p className="mt-2 leading-snug">{t("Checked on {total} later events that weren't used to choose the number: everyone would still have been fed at {n} of them, with {k} fewer meals wasted.", { total: w.checked_on, n: w.enough_food, k: w.meals_saved })}</p>
      </div>
      <figure>
        <div className="flex h-32 items-end gap-[6px]" onMouseLeave={() => setOn(null)}>
          {w.recent.map((r, i) => (
            <button key={r.day + i} type="button" className="flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} aria-label={`${short(r.day)}: ${t("{n} eaten", { n: r.cooked - r.surplus })}, ${t("{n} left over", { n: r.surplus })}`}>
              <motion.span initial={{ height: 0 }} whileInView={{ height: `${(r.cooked / max) * 100}%` }} viewport={{ once: true }} transition={{ duration: .6, delay: i * .035, ease: [.2, .8, .3, 1] }} className="mx-auto flex w-full max-w-7 flex-col gap-[2px] overflow-hidden rounded-full" style={{ opacity: on === null || on === i ? 1 : .5 }}>
                <span className="block bg-surplus" style={{ flexGrow: r.surplus }} /><span className="block bg-eaten" style={{ flexGrow: r.cooked - r.surplus }} />
              </motion.span>
            </button>
          ))}
        </div>
        <figcaption className="figures mt-2 flex flex-wrap gap-x-4 text-sm"><span className="font-semibold">{short(last.day)}</span>
          <span><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-eaten" />{t("{n} eaten", { n: last.cooked - last.surplus })}</span><span><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-surplus" />{t("{n} left over", { n: last.surplus })}</span></figcaption>
      </figure>
    </article>
  );
}

export function Prevent() {
  const { sid, say } = useRescue();
  const [data, setData] = useState<Data | null>(null);
  const [bad, setBad] = useState("");
  useEffect(() => { call<Data>("/api/insights").then(setData).catch((e) => setBad(e.message)); }, []);
  const standby = async (e: Forecast) => {
    try {
      const r = await call<{ volunteers: string[]; shelters: string[]; space: number }>(`/api/s/${sid}/standby/${e.id}`, {});
      say(t("{who} on standby", { who: r.volunteers.map(server).join(", ") }));
    } catch (err) { say((err as Error).message); }
  };
  if (!data) return <main className="p-6 text-lg" role="status">{server(bad) || t("This takes a moment.")}</main>;
  const a = data.forecast.accuracy;
  return (
    <main className="pb-6">
      <p className="mb-4 max-w-[72ch] px-1 text-lg text-ink-soft leading-snug">{t("Meals likely to be left over, based on the most similar past events. Drivers can be ready before the donor calls.")}</p>
      <div className="rounded-xl bg-steel-light p-5"><Ranges rows={data.forecast.events} act={standby} /></div>
      <p className="mt-3 max-w-[80ch] px-1 leading-snug text-ink-soft">{t("Tested on {total} past events, each forecast without seeing its own result: typically {n} meals off, against {k} for a plain average. This history is sample data made for the demo.", { total: a.events, n: a.typical_error, k: a.average_error })}</p>
      <h2 className="title mt-9 mb-4 px-1">{t("Cook less, waste less")}</h2>
      {data.waste.map((w) => <Kitchen key={w.kind} w={w} />)}
    </main>
  );
}
