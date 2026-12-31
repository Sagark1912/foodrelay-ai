import { animate, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { T, t } from "../i18n";
import { useRescue } from "../lib/api";
import { span } from "../lib/format";
import type { Donation } from "../lib/types";

/** The end of a rescue: what arrived, what went wrong on the way, and what replanning saved. */
export function Finish({ d, onClose }: { d: Donation; onClose: () => void }) {
  const { state, sid } = useRescue(), still = useReducedMotion();
  const drops = state.drops.filter((x) => x.donation_id === d.id), done = drops.filter((x) => x.status === "delivered");
  const got = done.reduce((n, x) => n + (x.received_meals ?? 0), 0);
  // meals that would have arrived if nobody had planned again
  const alone = done.filter((x) => x.first_plan).reduce((n, x) => n + (x.received_meals ?? 0), 0), trouble = state.totals.trouble;
  const left = (d.deadline ?? 0) - Math.max(0, ...done.map((x) => x.delivered_at ?? 0));
  const [n, setN] = useState(still ? got : 0);
  useEffect(() => { if (still) return; const run = animate(0, got, { duration: 1.5, ease: "easeOut", onUpdate: (v) => setN(Math.round(v)) }); return () => run.stop(); }, [got, still]);
  return (
    <div className="absolute inset-0 z-[950] grid place-items-center p-4">
      <motion.section role="dialog" aria-label={t("Rescue finished")} initial={still ? false : { y: -520, rotate: -5 }} animate={{ y: 0, rotate: 0 }} transition={{ type: "spring", stiffness: 120, damping: 15 }} className="ticket max-h-full w-full max-w-md">
        <div className="ticket-paper px-6 pt-6 pb-9">
          <p className="wide figures text-[4.6rem] leading-none font-medium">{n}</p>
          <h2 className="mt-1 text-2xl">{t("of {total} meals reached people", { total: d.meals })}</h2>
          <div className="dash my-4" />
          <ul className="grid gap-2 text-lg leading-snug">
            <li>{trouble ? <T k="**{n} things** went wrong on the way." n={trouble} /> : t("Nothing went wrong this time. Try breaking something.")}</li>
            {got > alone && <li><T k="Without replanning, **{n} meals** would have arrived. The agent saved the other {rest}." n={alone} rest={got - alone} /></li>}
            {got > 0 && <li><T k="The last box arrived with **{span}** to spare." span={span(left)} /></li>}
            {got < d.meals && <li>{t("{n} meals can't be served safely, so they go to waste recovery.", { n: d.meals - got })}</li>}
          </ul>
          <div className="mt-5 flex flex-wrap gap-2"><a href="/start" className="btn btn-main">{t("Run it again")}</a><Link href={`/r/${sid}/passport/${d.id}`} className="btn btn-plain">{t("Food passport")}</Link><button className="btn btn-plain" onClick={onClose}>{t("Close")}</button></div>
        </div>
      </motion.section>
    </div>
  );
}
