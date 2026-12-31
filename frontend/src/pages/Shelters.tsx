import { Link } from "wouter";
import { Capsules } from "../components/Stats";
import { server, t } from "../i18n";
import { useRescue } from "../lib/api";
import { time } from "../lib/format";

export function Shelters() {
  const { state, sid } = useRescue();
  const rows = [...state.recipients].sort((a, b) => b.need - a.need);
  return (
    <main className="pb-6">
      <p className="mb-4 max-w-[72ch] px-1 text-lg text-ink-soft leading-snug">{t("The nearest shelter isn't always the one that has waited longest. Need combines meals each shelter asked for but didn't get with the days since its last delivery.")}</p>
      <div className="overflow-x-auto rounded-xl bg-steel-light p-2">
        <table className="figures w-full min-w-[46rem] border-separate border-spacing-y-1.5 text-left">
          <thead><tr className="text-ink-soft">{[t("Shelter"), t("Need, out of 100"), t("Missed meals"), t("Last delivery"), t("Room today"), t("Phone page")].map((h) => <th key={h} className="px-4 pt-3 pb-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="bg-white [&>td:first-child]:rounded-l-lg [&>td:last-child]:rounded-r-lg">
                <td className="px-4 pt-3 pb-2.5 leading-tight"><b>{server(r.name)}</b><br /><span className="text-sm text-ink-soft">{[t("{n} people", { n: r.people }), r.avoids.length && t("Can't take {what}.", { what: server(r.avoids.join(", ")) }), r.opens_at && t("Opens at {time}", { time: time(r.opens_at) })].filter(Boolean).join(". ")}</span></td>
                <td className="px-4"><span className="flex items-center gap-3"><b className="w-7 pt-0.5">{r.need}</b><span className="block w-40"><Capsules part={r.need / 100} /></span></span></td>
                <td className="px-4">{r.unmet_meals}</td>
                <td className="px-4">{r.days_since_last ? t("{n} days ago", { n: r.days_since_last }) : t("Today")}</td>
                <td className="px-4">{r.open ? r.room : <span className="font-semibold text-kumkum">{t("Closed: {why}.", { why: server(r.closed_reason) })}</span>}</td>
                <td className="px-4 whitespace-nowrap"><Link href={`/r/${sid}/shelter/${r.id}`} target="_blank" className="font-semibold text-leaf underline underline-offset-2">{t("Open")}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="mt-8 mb-3 text-2xl">{t("Volunteers")}</h2>
      <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {state.volunteers.map((v) => (
          <li key={v.id} className="rounded-xl bg-steel-light p-4 leading-snug"><b className="text-lg font-medium">{server(v.name)}</b>, {server(v.area)}. {t("{vehicle} for {n} meals.", { vehicle: server(v.vehicle), n: v.capacity })}<br />
            <span className={v.status !== "available" || !v.checklist_ok ? "font-semibold text-kumkum" : "text-ink-soft"}>{!v.checklist_ok ? t("Can't drive until the hygiene checklist is done") : v.status === "broken" ? t("Broken down.") : v.status === "offline" ? t("Not available.") : v.busy ? t("On a delivery") : v.standby_for ? t("On standby for a forecast") : t("Available")}</span><br />
            {v.checklist_ok && <Link href={`/r/${sid}/volunteer/${v.id}`} target="_blank" className="font-semibold text-leaf underline underline-offset-2">{`${t("Phone page")}: ${server(v.name)}`}</Link>}</li>
        ))}
      </ul>
    </main>
  );
}
