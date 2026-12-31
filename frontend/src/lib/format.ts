import { clock, server, t } from "../i18n";
import type { Drop, State } from "./types";

export function time(minutes: number | null | undefined): string {
  if (minutes == null) return t("not set");
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440, h = Math.floor(m / 60);
  return clock(`${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}${minutes >= 1440 ? " tomorrow" : ""}`);
}
export function span(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return m < 60 ? t("{m} min", { m }) : t("{h} h {m} min", { h: Math.floor(m / 60), m: String(m % 60).padStart(2, "0") });
}
export const byId = <T extends { id: string }>(rows: T[], id: string | null | undefined) => rows.find((r) => r.id === id);

export function spare(state: State, d: Drop): number {
  const deadline = byId(state.donations, d.donation_id)?.deadline ?? 0;
  return deadline - d.eta - 2;
}

/** What is happening to a delivery, in the words a dispatcher would use. */
export function statusText(state: State, d: Drop): string {
  const v = byId(state.volunteers, d.volunteer_id)!, r = byId(state.recipients, d.recipient_id)!;
  switch (d.status) {
    case "asking": return d.volunteer_reply === "pending" && d.recipient_reply === "pending" ? t("Waiting for both to answer") : t("Waiting for {who}", { who: server(d.volunteer_reply === "pending" ? v.name : r.area) });
    case "confirmed": return d.after ? t("Next trip") : t("Confirmed");
    case "to_pickup": return t("{who} is on the way to collect", { who: server(v.name) });
    case "loading": return t("Loading and checking");
    case "to_dropoff": return t("On the road");
    case "arrived": return t("Waiting for the QR check");
    case "delivered": return t("{n} meals confirmed", { n: d.received_meals ?? 0 });
    case "cancelled": return server(d.cancel_reason);
  }
}

export const aim = (a: string) => t(a === "fairness" ? "Need first" : a === "speed" ? "Fastest" : "Fewest trips");
