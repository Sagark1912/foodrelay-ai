import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { server } from "../i18n";
import { useRescue } from "../lib/api";
import { byId } from "../lib/format";

interface Scrap { id: string; x: number; y: number; w: number; meals: number; to: string; who: string; spin: number }

/** When a delivery is cancelled, its ticket tears off the rail and falls past everything on the screen. */
export function FallingTickets() {
  const { state } = useRescue(), still = useReducedMotion();
  const [scraps, setScraps] = useState<Scrap[]>([]);
  const spots = useRef(new Map<string, DOMRect>()), seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const off = state.drops.filter((d) => d.status === "cancelled");
    if (!seen.current) seen.current = new Set(off.map((d) => d.id));
    const fresh = off.filter((d) => !seen.current!.has(d.id));
    fresh.forEach((d) => seen.current!.add(d.id));
    if (fresh.length && !still) {
      setScraps((s) => [...s, ...fresh.flatMap((d, i) => {
        const at = spots.current.get(d.id);
        return at ? [{ id: d.id, x: at.x, y: at.y, w: at.width, meals: d.meals, to: byId(state.recipients, d.recipient_id)!.area, who: byId(state.volunteers, d.volunteer_id)!.name, spin: i % 2 ? 40 : -34 }] : [];
      })]);
    }
    // remember where each live ticket hangs, ready for the moment it is torn off
    spots.current.clear();
    document.querySelectorAll<HTMLElement>("[data-ticket]").forEach((el) => spots.current.set(el.dataset.ticket!, el.getBoundingClientRect()));
  }, [state, still]);
  return createPortal(
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[1900] overflow-hidden">
      {scraps.map((s) => (
        <motion.div key={s.id} className="ticket absolute" style={{ left: s.x, top: s.y, width: s.w }} initial={{ y: 0, rotate: 0 }}
          animate={{ y: [0, -14, window.innerHeight - s.y + 60], x: [0, s.spin * .2, s.spin * 2.6], rotate: [0, s.spin * -.12, s.spin * 1.7] }} transition={{ duration: 1.15, times: [0, .14, 1], ease: ["easeOut", [.45, 0, .85, .55]] }}
          onAnimationComplete={() => setScraps((l) => l.filter((x) => x.id !== s.id))}>
          <div className="ticket-paper px-3 pt-4 pb-6" style={{ ["--paper" as string]: "#fae3df" }}><p className="flex items-baseline justify-between"><b className="narrow figures text-4xl leading-none font-medium line-through decoration-kumkum decoration-3">{s.meals}</b><span className="narrow text-sm font-semibold">{server(s.who)}</span></p><p className="mt-1 font-bold">{server(s.to)}</p></div>
        </motion.div>
      ))}
    </div>, document.body);
}
