import { useContext, useState } from "react";
import { clock, server, t } from "../i18n";
import { useRescue } from "../lib/api";
import { aim, byId } from "../lib/format";
import type { PlanOption, Proposal } from "../lib/types";
import { PreviewPlan } from "./AgentPanel";

function Trips({ rows, off = false }: { rows: [string, string, number][]; off?: boolean }) {
  const { state } = useRescue();
  return <ul className={`mt-1.5 grid gap-1.5 text-sm leading-snug ${off ? "text-ink-soft" : ""}`}>{rows.map(([v, r, n], i) => (
    <li key={i}><b className={`figure mr-1 text-xl leading-none ${off ? "line-through decoration-kumkum decoration-2" : ""}`}>{n}</b> {server(byId(state.volunteers, v)?.name)}, {server(byId(state.recipients, r)?.area)}</li>))}</ul>;
}

/** The old plan beside the new one. A person decides, and may pick any other plan that passed the checks. */
export function Approve({ p }: { p: Proposal }) {
  const { act } = useRescue(), show = useContext(PreviewPlan), [busy, setBusy] = useState(false);
  const best = p.options.find((o) => o.plan_id === p.plan_id) ?? p.options[0], others = p.options.filter((o) => o !== best);
  const choose = async (o: PlanOption) => { setBusy(true); show(null); await act(`/proposals/${p.id}/approve`, { plan_id: o.plan_id }); setBusy(false); };
  const facts = (o: PlanOption) => `${t("{n} meals", { n: o.placed })}, ${clock(o.last_arrival)}, ${t("{m} min", { m: o.spare_min })} ${t("To spare").toLowerCase()}`;
  return (
    <section data-approve className="p-4 pb-3" aria-label={t("Approve the new plan")}>
      <h2 className="text-2xl">{t("Approve the new plan")}</h2>
      <p className="mt-1 leading-snug text-ink-soft">{p.trigger.split("\n").map(server).join(" ").replace(/\s*\([^()]*\b[DLPRQ]\d+\)/g, "")} {t("Nothing changes until you approve.")}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-white p-3"><h3 className="text-sm">{t("Before")}</h3><Trips off rows={p.before.map((b) => [b.volunteer_id, b.recipient_id, b.meals])} /></div>
        <div className="rounded-lg bg-turmeric p-3" onMouseEnter={() => show(best)} onMouseLeave={() => show(null)}><h3 className="text-sm">{t("New plan")}</h3><Trips rows={best.moves} /></div>
      </div>
      {p.reason && <p className="mt-2.5 leading-snug font-medium">{server(p.reason)}</p>}
      <p className="figures mt-1 text-sm text-ink-soft">{aim(best.aim)}: {facts(best)}</p>
      <button className="btn btn-main mt-3 w-full text-lg" disabled={busy} onClick={() => choose(best)}>{t("Approve the new plan")}</button>
      {others.length > 0 && <><h3 className="mt-3.5 text-sm">{t("Or choose another checked plan")}</h3>
        <ul className="mt-1.5 grid gap-1.5">{others.map((o) => (
          <li key={o.plan_id} className="flex items-center justify-between gap-2 rounded-lg bg-white py-2 pr-2 pl-3" onMouseEnter={() => show(o)} onMouseLeave={() => show(null)}>
            <span className="text-sm leading-snug"><b className="font-medium">{aim(o.aim)}</b><br /><span className="figures text-ink-soft">{facts(o)}</span></span>
            <button className="btn btn-plain min-h-10 shrink-0 px-3.5 text-sm" disabled={busy} onFocus={() => show(o)} onBlur={() => show(null)} onClick={() => choose(o)}>{t("Use this plan")}</button>
          </li>))}</ul></>}
    </section>
  );
}
