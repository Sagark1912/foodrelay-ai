import { server, t } from "../i18n";
import { useRescue } from "../lib/api";
import { byId, time } from "../lib/format";
import { isActive } from "../lib/types";

/** Time left, on one line: now, each arrival, the minutes kept free, and the limit. */
export function DeliveryWindow({ donationId }: { donationId: string }) {
  const { state } = useRescue();
  const d = byId(state.donations, donationId)!;
  if (!d.deadline || d.signed_at == null || d.status === "blocked") return null;
  const from = d.signed_at, to = Math.max(d.deadline, from + 11), at = (x: number) => `${Math.min(100, Math.max(0, ((x - from) / (to - from)) * 100))}%`;
  const drops = state.drops.filter((x) => x.donation_id === d.id && (isActive(x) || x.status === "delivered")).sort((a, b) => a.eta - b.eta);
  const pips: { when: number; names: string[]; done: boolean; late: boolean }[] = [];
  for (const x of drops) {
    const when = x.delivered_at ?? x.eta, area = byId(state.recipients, x.recipient_id)!.area, name = server(area).split(" ")[0], done = x.status === "delivered", late = !done && when + 2 > to;
    const near = pips.find((p) => Math.abs(p.when - when) < (to - from) * Math.max(.07, (p.names.join(", ").length + name.length) * .0056) && p.done === done && p.late === late);
    if (near) { if (!near.names.includes(name)) near.names.push(name); } else pips.push({ when, names: [name], done, late });
  }
  return (
    <figure className="px-4 pt-3 pb-3" aria-label={t("Hand over by {time}", { time: time(to) })}>
      <div className="relative h-11">
        <div className="absolute inset-x-0 top-6 h-2 rounded-full bg-white " />
        <div className="absolute top-6 left-0 h-2 rounded-l-full bg-ink" style={{ width: at(state.clock) }} />
        <div className="absolute top-6 h-2 rounded-r-full bg-[repeating-linear-gradient(135deg,var(--color-kumkum)_0_3px,#fff_3px_6px)]" style={{ left: at(to - 10), right: 0 }} />
        {pips.map((p, i) => (
          <span key={i} className="absolute top-0 -translate-x-1/2 transition-[left] duration-500" style={{ left: at(p.when), zIndex: i }} title={time(p.when)}>
            <span className={`block rounded-full px-2 py-0.5 text-xs leading-4 font-medium whitespace-nowrap ${p.done ? "bg-ink text-white" : p.late ? "bg-kumkum text-white" : "bg-turmeric"}`}>{p.done ? "✓ " : ""}{p.names.length > 2 ? t("{who} and {n} more", { who: p.names.slice(0, 2).join(", "), n: p.names.length - 2 }) : p.names.join(", ")}</span>
            <span className="mx-auto block h-2.5 w-0.5 bg-ink" />
          </span>
        ))}
        <span className="absolute top-4 h-6 w-1 -translate-x-1/2 rounded bg-ink" style={{ left: at(state.clock) }} />
      </div>
      <figcaption className="narrow figures flex flex-wrap justify-between gap-x-4 text-sm text-ink-soft">
        <span>{t("Signed off at {time}", { time: time(from) })}</span><span><span className="hidden sm:inline">{t("The striped 10 minutes are kept free.")} </span><b className="text-ink">{t("Hand over by {time}", { time: time(to) })}</b></span>
      </figcaption>
    </figure>
  );
}
