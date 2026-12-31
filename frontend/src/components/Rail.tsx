import { AnimatePresence, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useRef } from "react";
import { after, server, t } from "../i18n";
import { useRescue } from "../lib/api";
import { byId, span, spare, statusText, time } from "../lib/format";
import { play } from "../lib/sound";
import type { Drop } from "../lib/types";
import { isActive } from "../lib/types";

const paper = (d: Drop) => (d.status === "asking" ? "var(--color-turmeric)" : d.status === "cancelled" ? "var(--color-copy-pink)" : d.status === "delivered" ? "var(--color-sky)" : "#fff");
const order = (d: Drop) => (isActive(d) ? 0 : d.status === "delivered" ? 1 : 2);
const PULL = 46;

function Ticket({ d, open, onOpen }: { d: Drop; open: boolean; onOpen: () => void }) {
  const { state, act } = useRescue();
  const v = byId(state.volunteers, d.volunteer_id)!, r = byId(state.recipients, d.recipient_id)!;
  const left = spare(state, d), off = d.status === "cancelled", still = useReducedMotion();
  const can = !still && isActive(d) && d.status !== "arrived", road = d.status === "to_dropoff";
  const y = useMotionValue(0), tilt = useTransform(y, [0, PULL * 1.6], [0, -7]), warn = useTransform(y, [8, PULL], [0, 1]);
  const dragged = useRef(false);
  return (
    <motion.button data-ticket={isActive(d) ? d.id : undefined} onClick={() => { if (!dragged.current) onOpen(); dragged.current = false; }} aria-pressed={open}
      aria-label={`${t("{n} meals to {place}", { n: d.meals, place: server(r.name) })}, ${server(v.name)}. ${statusText(state, d)}`} style={{ y, rotate: tilt, transformOrigin: "100% 0" }}
      drag={can ? "y" : false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: .62 }} whileHover={can ? { rotate: -1.2 } : undefined}
      onDragStart={() => { dragged.current = true; }}
      onDragEnd={(_, i) => { if (y.get() > PULL || i.offset.y > PULL * 1.7) { play("tear"); act(`/volunteer/${v.id}/${road ? "breakdown" : "cancel"}`); } window.setTimeout(() => { dragged.current = false; }, 60); }}
      className={`ticket relative block w-48 rounded-xl shrink-0 text-left ${can ? "cursor-grab touch-pan-x active:cursor-grabbing" : ""}`}>
      <span className="ticket-paper block px-4 pt-3 pb-3" style={{ ["--paper" as string]: paper(d), boxShadow: open ? "inset 0 0 0 2.5px var(--color-ink)" : undefined }}>
        <span className="flex items-baseline justify-between gap-2">
          <span className={`narrow figures figure text-4xl leading-none ${off ? "line-through decoration-kumkum decoration-3" : ""}`}>{d.meals}</span>
          <span className="narrow truncate text-sm">{server(v.name)}, {after(v.vehicle)}</span>
        </span>
        <span className="mt-1 block truncate text-base leading-tight font-medium">{server(r.area)}</span>
        <span className="dash my-1 block" />
        <span className={`block min-h-[3.6rem] text-sm leading-tight ${off ? "font-semibold text-kumkum" : ""}`}>
          {statusText(state, d)}
          {isActive(d) && d.status !== "arrived" && <span className={`figures mt-0.5 block font-semibold ${left < 10 ? "text-kumkum" : ""}`}>{left < 0 ? t("Due {time}, too late", { time: time(d.eta) }) : t("Due {time}", { time: time(d.eta) })}</span>}
          {d.status === "delivered" && <span className="figures block font-semibold text-leaf">✓ {time(d.delivered_at)}</span>}
        </span>
      </span>
      {can && <motion.span aria-hidden="true" style={{ opacity: warn }} className="absolute inset-0 grid rounded-xl place-items-center bg-kumkum px-3 text-center text-lg leading-tight font-bold text-white">{road ? t("Break down {who}'s vehicle", { who: server(v.name) }) : t("Cancel {who}", { who: server(v.name) })}</motion.span>}
      <span className="sr-only">{isActive(d) ? t("{span} to spare", { span: span(left) }) : ""}</span>
    </motion.button>
  );
}

/** Every delivery hangs on the rail. Pull a ticket down to tear it off and take that driver out. */
export function Rail({ selected, onSelect }: { selected: string | null; onSelect: (id: string | null) => void }) {
  const { state } = useRescue();
  const drops = [...state.drops].sort((a, b) => order(a) - order(b) || (order(a) === 2 ? b.id.localeCompare(a.id) : a.eta - b.eta));
  return (
    <section aria-label={t("Deliveries")} className="pointer-events-none relative z-20 min-w-0">
      <div className="rail relative z-10" />
      <div className={`relative flex items-start gap-2.5 px-3 pt-0 ${drops.length ? "-mb-36 h-[calc(18rem+var(--tall,0rem))] overflow-x-auto overflow-y-hidden [scrollbar-width:none]" : "min-h-[7.5rem] pb-2"}`}>
        <AnimatePresence initial={false} mode="popLayout">
          {drops.map((d) => (
            <motion.div key={`${d.id}-${d.status === "cancelled"}`} layout className="pointer-events-auto" style={{ transformOrigin: "50% 0" }}
              initial={d.status === "cancelled" ? { opacity: 0 } : { y: -170, rotate: -3 }} animate={{ y: 0, rotate: 0, opacity: 1 }} exit={{ opacity: 0, transition: { duration: .05 } }}
              transition={{ type: "spring", stiffness: 260, damping: 17 }}>
              <Ticket d={d} open={selected === d.id} onOpen={() => onSelect(selected === d.id ? null : d.id)} />
            </motion.div>
          ))}
        </AnimatePresence>
        {!drops.length && (state.started ? <p className="py-9 text-xl" role="status">{t("The agent is writing the first tickets.")}</p> : (
          <div className="max-w-[60rem] pt-4">
            <p className="wide text-2xl leading-tight text-balance">{t("500 meals are left. They have 90 minutes.")}</p>
            <p className="mt-1 max-w-[80ch] text-base text-ink-soft leading-snug">{t("Sign off the food, and the agent hangs a ticket here for every delivery. Then try to stop it: pull tickets off the rail, or click anything on the map.")}</p>
          </div>))}
      </div>
    </section>
  );
}
