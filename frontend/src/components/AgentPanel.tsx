import { createContext, useContext, useState } from "react";
import { clock, language, server, t } from "../i18n";
import { useRescue } from "../lib/api";
import { aim, time } from "../lib/format";
import type { PlanOption, Run, Step } from "../lib/types";

const title = (tool: string) => ({
  check_safety_requirements: t("Safety check"), find_recipients: t("Shelters"), allocate_food: t("Plans"), calculate_routes: t("Routes"), assign_volunteer: t("Assigned"), request_confirmation: t("Asked"),
  request_extra_capacity: t("More room"), monitor_delivery: t("Progress"), replan_rescue: t("Replanned"), verify_delivery: t("Confirmed"), stop_rescue: t("Stopped"),
}[tool] ?? tool);

/** Lets a row in the plan table draw its routes on the map. */
export const PreviewPlan = createContext<(o: PlanOption | null) => void>(() => undefined);

function Options({ options, chosen }: { options: PlanOption[]; chosen?: string }) {
  const show = useContext(PreviewPlan);
  return (
    <table className="figures mt-1.5 w-full border-separate border-spacing-y-0.5 text-sm">
      <thead><tr className="text-left text-ink-soft">{[t("Plan"), t("Meals"), t("Last drop"), t("To spare"), t("Need met")].map((h) => <th key={h} className="pr-1 align-bottom leading-tight font-medium">{h}</th>)}</tr></thead>
      <tbody>
        {options.map((o) => (
          <tr key={o.plan_id} tabIndex={0} aria-label={aim(o.aim)} onMouseEnter={() => show(o)} onMouseLeave={() => show(null)} onFocus={() => show(o)} onBlur={() => show(null)}
            className={`cursor-help transition-colors ${o.plan_id === chosen ? "bg-turmeric font-semibold" : "bg-steel-light/70 hover:bg-sky"}`}>
            <td className="rounded-l px-1.5 pt-1 pb-0.5 leading-tight">{aim(o.aim)}{o.plan_id === chosen && <span className="sr-only"> ({t("chosen")})</span>}</td>
            <td className="pt-1 pb-0.5">{o.placed}</td><td className="pt-1 pb-0.5">{clock(o.last_arrival)}</td><td className="pt-1 pb-0.5">{t("{m} min", { m: o.spare_min })}</td><td className="rounded-r pt-1 pb-0.5">{o.need_score}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function StepRow({ s, next }: { s: Step; next: Step[] }) {
  const reason = typeof s.args.reason === "string" ? s.args.reason : "";
  const chosen = next.find((n) => n.ok && n.tool === "assign_volunteer" && s.data.options?.some((o) => o.plan_id === n.data.plan_id))?.data.plan_id;
  const say = s.ok || language() === "en" ? server(s.say) : t("The rules refused this step, so the agent looked for another way.");
  return (
    <li className={"grid gap-0.5 py-1.5"}>
      <span className={`narrow pt-px text-sm leading-tight font-medium ${s.ok ? "text-ink-soft" : "text-kumkum"}`}>{s.ok ? title(s.tool) : t("Refused")}</span>
      <div className="min-w-0 text-[.95rem] leading-snug">
        {say.split("\n").map((line, i) => <span key={i} className="block">{line}</span>)}
        {reason && s.ok && <span className="mt-1.5 block rounded-md bg-turmeric px-3 py-2 font-medium">{server(reason)}</span>}
        {!!s.data.options?.length && <Options options={s.data.options} chosen={chosen} />}
      </div>
    </li>
  );
}

function RunCard({ run, latest }: { run: Run; latest: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const show = open ?? (latest || run.status === "running"), model = `${run.provider === "adaption" ? "Adaption " : ""}${run.model.split("/").pop() ?? ""}`;
  const who = run.by === "rules" ? t("Decided by the backup rules.") : run.by === "both" ? t("Decided by {name} and the backup rules in {n} seconds.", { name: model, n: run.seconds }) : t("Decided by {name} in {n} seconds.", { name: model, n: run.seconds });
  return (
    <article className="mx-2.5 mb-2 rounded-lg bg-white px-4 py-3.5">
      <button className="flex w-full items-baseline justify-between gap-3 text-left" onClick={() => setOpen(!show)} aria-expanded={show}>
        <h3 className="text-lg leading-tight">{run.trigger.split("\n").map((line, i) => <span key={i} className="block">{server(line).replace(/\s*\([^()]*\b[DLPRQ]\d+\)/g, "")}</span>)}</h3>
        <span className="narrow figures shrink-0 text-sm text-ink-soft">{time(run.at)}</span>
      </button>
      {show && <ul className="mt-1.5">{run.steps.map((s, i) => <StepRow key={i} s={s} next={run.steps.slice(i + 1)} />)}</ul>}
      {run.status === "running" ? <Working /> : <p className={`leading-snug ${show ? "mt-1.5" : "mt-0.5 text-ink-soft"}`}>{server(run.summary).split("\n").join(" ")}</p>}
      {show && run.status === "done" && (run.steps.length > 0 || run.note) && <p className="narrow mt-1 text-sm text-ink-soft">{who} {server(run.note)}</p>}
    </article>
  );
}

function Working() {
  return (
    <p className="flex items-center gap-2 py-1 font-semibold" role="status">
      <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true">{["#17191c", "#6d7a72", "#a9b8ae"].map((c, i) => <circle key={c} cx={3 + i * 8} cy="7" r="3" fill={c}><animate attributeName="r" values="1.5;3;1.5" dur="1s" begin={`${i * .18}s`} repeatCount="indefinite" /></circle>)}</svg>
      {t("Working it out. The clock has slowed down.")}
    </p>
  );
}

export function AgentPanel() {
  const { state } = useRescue(), [tab, setTab] = useState<"agent" | "log">("agent"), runs = [...state.runs].reverse();
  const tone: Record<string, string> = { trouble: "text-kumkum font-semibold", blocked: "text-kumkum font-semibold", delivered: "text-leaf font-semibold", done: "font-bold", safety: "text-leaf font-semibold", confirmed: "text-peacock", standby: "text-peacock" };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex gap-1.5 p-2.5" role="tablist" aria-label={t("Agent decisions")}>
        {([["agent", t("Agent decisions")], ["log", t("Everything that happened")]] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`min-h-11 rounded-full px-4 text-[.95rem] leading-tight ${tab === id ? "bg-ink text-white" : "bg-white hover:bg-sky"}`}>{label}</button>
        ))}
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto pb-1" role="tabpanel" tabIndex={0} aria-label={tab === "agent" ? t("Agent decisions") : t("Everything that happened")}>
        {tab === "agent" ? (runs.length ? runs.map((r, i) => <RunCard key={r.id} run={r} latest={i === 0} />)
          : <p className="px-4 py-6 text-ink-soft">{t("Each decision appears here: what happened, the plans the agent compared, and why it chose one.")}</p>)
          : <ol className="mx-2.5 mb-2 rounded-lg bg-white px-4 py-3">{[...state.events].reverse().map((e) => (
            <li key={e.id} className="grid grid-cols-[4.6rem_1fr] gap-2 py-1 leading-snug">
              <span className="narrow figures text-sm text-ink-soft">{time(e.at)}</span>
              <span className={tone[e.kind]}><b className="font-semibold">{server(e.who)}:</b> {server(e.text)}</span>
            </li>))}</ol>}
      </div>
    </div>
  );
}
