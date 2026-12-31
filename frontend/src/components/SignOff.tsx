import { useState } from "react";
import { server, t } from "../i18n";
import { useRescue } from "../lib/api";
import { byId } from "../lib/format";
import type { Check, Donation } from "../lib/types";

export function Checks({ checks }: { checks: Check[] }) {
  return (
    <ul className="grid gap-1.5">
      {checks.map((c) => (
        <li key={c.id} className="grid grid-cols-[1.5rem_1fr] gap-x-2 leading-snug">
          <span aria-hidden="true" className={`mt-0.5 grid h-5 w-5 place-items-center rounded-full pt-0.5 text-xs font-medium text-white ${c.ok ? "bg-leaf" : c.ok === false ? "bg-kumkum" : "bg-turmeric-deep"}`}>{c.ok ? "✓" : c.ok === false ? "✕" : "?"}</span>
          <span><span className="sr-only">{c.ok ? t("Passed") : c.ok === false ? t("Failed") : t("Not known")} </span><b className="font-semibold">{server(c.label)}.</b> {server(c.detail)} <span className="narrow text-sm text-ink-soft">{server(c.source)}</span></span>
        </li>
      ))}
    </ul>
  );
}

/** A named person signs. The AI cannot do this step, and neither can a photo. */
export function SignOff({ d }: { d: Donation }) {
  const { state, act } = useRescue();
  const [name, setName] = useState("Kavitha Rao");
  const [busy, setBusy] = useState(false);
  const donor = byId(state.donors, d.donor_id)!;
  const sign = async (approve: boolean) => { setBusy(true); await act(`/donations/${d.id}/sign`, { name, approve }); setBusy(false); };
  return (
    <form className="p-4" onSubmit={(e) => { e.preventDefault(); sign(true); }}>
      <h2 className="text-2xl">{t("{n} meals of {item} are waiting", { n: d.meals, item: server(d.item) })}</h2>
      <p className="mt-1 mb-3 leading-snug">{server(donor.name)}, {server(donor.area)}. {t("A food safety supervisor signs before anything moves.")}</p>
      {d.report && <Checks checks={d.report.checks} />}
      <p className="mt-3 text-sm leading-snug text-ink-soft">{t("Clause numbers are from FSSAI's 2019 surplus food regulations. They set no hours and no hot-holding temperature, so those limits are this kitchen's own policy.")}</p>
      <div className="sticky bottom-0 -mx-4 -mb-4 mt-3 bg-white px-4 pt-3 pb-4 shadow-[0_-8px_12px_-8px_rgb(42_18_56/.25)]">
      <label className="block font-semibold">{t("Supervisor's name")}
        <input className="field mt-1 font-normal" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-main grow text-lg" disabled={busy || !name.trim()}>{t("Sign off and start the rescue")}</button>
        <button type="button" className="btn btn-stop" disabled={busy || !name.trim()} onClick={() => sign(false)}>{t("Reject")}</button>
      </div>
      </div>
    </form>
  );
}
