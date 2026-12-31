import { useState } from "react";
import { Link } from "wouter";
import { t } from "../i18n";
import { useRescue } from "../lib/api";
import { Icon } from "./Icons";

const saved = () => { try { return localStorage.getItem("foodrelay-guide") !== "off"; } catch { return true; } };

/** One line that says what to try next, so a first-time visitor sees the whole story. */
export function Guide() {
  const { state, sid } = useRescue(), [on, setOn] = useState(saved);
  if (!on) return null;
  const stopped = state.totals.disposed > 0 || state.lots.some((l) => l.status === "held"), over = state.donations.some((d) => d.status === "closed"), road = state.drops.some((d) => d.status === "to_dropoff");
  const [step, text] = !state.started ? [1, t("Check the food details, then press Sign off and start the rescue.")]
    : state.proposals.length ? [3, t("Compare the old plan with the new one, then approve it.")]
    : stopped || over ? [5, t("Open Adaption AI to see every request the AI answered.")]
    : !state.totals.trouble ? [2, t("Press Volunteer cancels, or pull a ticket down, and watch the plan change.")]
    : [4, road ? t("Press Food goes cold and see the safety rules stop it.") : t("Wait until food is on the road, then press Food goes cold.")];
  const hide = () => { setOn(false); try { localStorage.setItem("foodrelay-guide", "off"); } catch { /* private mode */ } };
  return (
    <aside aria-label={t("Guide")} className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-white py-2 pr-2 pl-3">
      <span className="figures grid h-8 shrink-0 place-items-center rounded-full bg-ink px-3 text-sm text-white">{step} / 5</span>
      <p role="status" className="min-w-[min(100%,14rem)] flex-1 leading-snug font-medium">{text}</p>
      <span className="flex gap-1.5">{step === 5 && <Link href={`/r/${sid}/adaption`} className="btn btn-leaf min-h-10 text-sm"><Icon name="brain" size={18} />{t("Adaption AI")}</Link>}
        <a href="/help" target="_blank" rel="noreferrer" className="btn btn-plain min-h-10 text-sm">{t("Step-by-step demo")}</a><button className="btn btn-plain min-h-10 text-sm" onClick={hide}>{t("Hide guide")}</button></span>
    </aside>
  );
}
