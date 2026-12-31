import type { ReactNode } from "react";
import { Link } from "wouter";
import { t } from "../i18n";
import { useRescue } from "../lib/api";
import { byId, span, time } from "../lib/format";
import { isActive } from "../lib/types";
import { Icon, Tile, type IconName } from "./Icons";

/** Eight capsules that fill from the left. The last one fills partway, so small steps still show. */
export function Capsules({ part, empty = "border-ink/35" }: { part: number; empty?: string }) {
  const full = Math.min(1, Math.max(0, part)) * 8;
  return (
    <span className="flex h-8 gap-0.5 sm:h-10 sm:gap-1" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => {
        const fill = Math.min(1, Math.max(0, full - i));
        return <span key={i} className={`relative max-w-[1.6rem] flex-1 overflow-hidden rounded-full border border-dashed ${empty}`}><span className="absolute -inset-px origin-bottom bg-current transition-transform duration-700" style={{ transform: `scaleY(${fill})` }} /></span>;
      })}
    </span>
  );
}

function Card({ icon, title, figure, of, chip, part, look, chipLook }: { icon: IconName; title: string; figure: string; of: string; chip: string; part: number; look: string; chipLook: string }) {
  return (
    <section aria-label={title} className={`flex min-w-0 flex-col justify-between gap-2.5 rounded-xl p-3 transition-colors sm:p-4 duration-500 ${look}`}>
      <div className="flex items-center gap-2.5"><Tile name={icon} /><h2 className="min-w-0 text-base leading-tight font-medium">{title}</h2><span className={`figures ml-auto rounded-full px-2.5 max-sm:hidden py-1 text-sm leading-none font-medium whitespace-nowrap ${chipLook}`}>{chip}</span></div>
      <p className="figures flex flex-wrap items-baseline gap-x-2"><span className="figure text-[2rem] sm:text-[2.6rem] leading-none">{figure}</span><span className="text-sm leading-tight">{of}</span></p>
      <Capsules part={part} empty={look.includes("text-white") ? "border-white/60" : undefined} />
    </section>
  );
}

const Dark = ({ children }: { children: ReactNode }) => (
  <section className="on-leaf relative flex min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-xl bg-ink p-4 text-white max-md:col-span-full">
    <svg viewBox="0 0 200 200" className="absolute -top-8 -right-10 h-52 w-52" aria-hidden="true"><path d="M20 172C4 78 74 12 188 16c8 108-52 176-144 164" fill="#26382e" /><path d="M26 178C60 120 104 74 164 42M70 124 62 66M70 124l62 6M108 84l-2-42M108 84l52 6" fill="none" stroke="#e6fb8a" strokeOpacity=".55" strokeWidth="2.5" strokeLinecap="round" /></svg>
    {children}
  </section>
);

/** The three numbers that say how this rescue is going. */
export function Stats({ donationId }: { donationId: string }) {
  const { state, sid } = useRescue(), d = byId(state.donations, donationId)!;
  const got = state.drops.filter((x) => x.donation_id === d.id).reduce((n, x) => n + (x.received_meals ?? 0), 0);
  const thrown = state.disposals.filter((x) => x.donation_id === d.id).reduce((n, x) => n + x.meals, 0);
  const over = d.status === "closed" || d.status === "blocked", whole = Math.max(1, (d.deadline ?? 0) - (d.signed_at ?? d.created_at)), left = Math.max(0, (d.deadline ?? 0) - state.clock), late = !over && !!d.deadline && left < 20;
  const last = Math.max(0, ...state.drops.filter((x) => x.donation_id === d.id).map((x) => x.delivered_at ?? 0));
  const spare = over ? Math.max(0, (d.deadline ?? 0) - last) : left, moving = state.drops.filter(isActive).length;
  return (
    <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
      <Card icon="meal" title={t("Meals served")} figure={String(got)} of={thrown ? t("{n} went to waste recovery", { n: thrown }) : `/ ${d.meals}`} chip={`${Math.round((got / Math.max(1, d.meals)) * 100)}%`} part={got / Math.max(1, d.meals)} look="bg-steel-light" chipLook="bg-turmeric" />
      <Card icon="time" title={over ? t("To spare") : t("Time left")} figure={d.status === "blocked" ? t("Stopped") : over && !last ? "0" : d.deadline ? span(spare) : "–"} of={d.deadline ? t("Hand over by {time}", { time: time(d.deadline) }) : ""} chip={`${d.deadline ? Math.round(Math.min(1, spare / whole) * 100) : 0}%`} part={d.deadline ? spare / whole : 0}
        look={late || d.status === "blocked" ? "bg-kumkum text-white" : "bg-turmeric"} chipLook="bg-white text-ink" />
      <Dark>
        <p className="relative max-w-[15ch] text-[1.3rem] leading-tight">{state.thinking ? t("The agent is planning") : !state.started ? t("Sign off the food to begin") : state.totals.trouble ? t("{n} problems handled so far", { n: state.totals.trouble }) : moving ? t("{n} deliveries moving", { n: moving }) : t("Nothing is moving now")}</p>
        {over ? <a href="/start" className="btn btn-plain relative">{t("Start a new rescue")}<Icon name="play" size={18} /></a> : <Link href={`/r/${sid}/passport/${d.id}`} className="btn btn-plain relative">{t("Food passport")}<Icon name="play" size={18} /></Link>}
      </Dark>
    </div>
  );
}
