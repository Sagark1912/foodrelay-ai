export type Point = [number, number];
export type DropStatus = "asking" | "confirmed" | "to_pickup" | "loading" | "to_dropoff" | "arrived" | "delivered" | "cancelled";
export interface RouteLeg { points: Point[]; minutes: number; km: number; source: "road" | "estimate" }
export interface Drop {
  id: string; donation_id: string; lot_id: string; recipient_id: string; volunteer_id: string; meals: number; status: DropStatus;
  asked: boolean; asked_at: number | null; volunteer_reply: "pending" | "yes" | "no"; recipient_reply: "pending" | "yes" | "no"; after: string | null; first_plan: boolean;
  in_vehicle: boolean; pickup_route?: RouteLeg | null; drop_route?: RouteLeg | null; elapsed: number; eta: number; risk_flagged: boolean;
  picked_up_at: number | null; arrived_at: number | null; delivered_at: number | null; received_meals: number | null; received_temp: number | null; cancel_reason: string;
}
export interface Donor { id: string; name: string; kind: string; area: string; lat: number; lng: number; registration: string }
export interface Recipient {
  id: string; name: string; area: string; lat: number; lng: number; capacity: number; people: number; opens_at: number; open: boolean; closed_reason: string;
  avoids: string[]; unmet_meals: number; days_since_last: number; received: number; room: number; need: number; human: boolean;
}
export interface Volunteer {
  id: string; name: string; area: string; lat: number; lng: number; vehicle: string; capacity: number; checklist_ok: boolean;
  status: "available" | "offline" | "broken"; standby_for: string | null; human: boolean; busy: boolean;
}
export interface Check { id: string; label: string; ok: boolean | null; detail: string; source: string }
export interface Donation {
  id: string; donor_id: string; item: string; batch: string; meals: number; veg: boolean | null; allergens: string[]; prepared_at: number | null;
  storage: string | null; temp_c: number | null; status: "needs_info" | "awaiting_signoff" | "approved" | "blocked" | "closed";
  report: { decision: string; checks: Check[]; deadline: number | null; deadline_basis: string } | null; deadline: number | null; signed_by: string; signed_at: number | null; created_at: number;
}
export interface Lot {
  id: string; donation_id: string; meals: number; place: "donor" | "vehicle" | "roadside"; volunteer_id: string | null; lat: number; lng: number;
  temp_c: number | null; probe_fault: boolean; status: string; hold_reason: string; unplaced: number;
}
export interface PlanOption { plan_id: string; lot_id: string; moves: [string, string, number][]; aim: "fairness" | "speed" | "fewest_trips"; placed: number; unplaced: number; need_score: number; last_arrival: string; spare_min: number }
export interface Step { tool: string; say: string; ok: boolean; args: Record<string, unknown>; data: { options?: PlanOption[]; plan_id?: string; aim?: string; drop_ids?: string[] }; by: "model" | "rules" }
export interface Run {
  id: string; at: number; trigger: string; status: "running" | "done"; by: "model" | "rules" | "both"; model: string; provider: string; note: string;
  steps: Step[]; summary: string; seconds: number; requests: number;
}
export interface LogEvent { id: number; at: number; kind: string; who: string; text: string }
export interface Processor { id: string; name: string; kind: string; area: string; lat: number; lng: number }
export interface Ask { id: string; recipient_id: string; meals: number; asked_at: number; reply: "pending" | "yes" | "no"; agreed: number }
export interface Proposal {
  id: string; run_id: string; lot_id: string; at: number; trigger: string; reason: string; by: "model" | "rules"; plan_id: string; options: PlanOption[];
  before: { volunteer_id: string; recipient_id: string; meals: number; reason: string }[];
}
export interface State {
  id: string; date: string; clock: number; speed: number; speed_now: number; paused: boolean; started: boolean; language: string; thinking: boolean; ai: boolean;
  donors: Donor[]; recipients: Recipient[]; volunteers: Volunteer[]; processors: Processor[]; donations: Donation[]; lots: Lot[]; drops: Drop[]; asks: Ask[];
  disposals: { lot_id: string; donation_id: string; meals: number; processor_id: string; reason: string; at: number }[];
  approval: boolean; proposals: Proposal[];
  jam: { lat: number; lng: number; radius_km: number; factor: number; until: number } | null;
  events: LogEvent[]; runs: Run[]; totals: { delivered: number; offered: number; disposed: number; trouble: number };
}
export interface Tick { clock: number; speed_now: number; thinking: boolean; at: Record<string, Point>; eta: Record<string, number>; temp: Record<string, number> }
export const ACTIVE: DropStatus[] = ["asking", "confirmed", "to_pickup", "loading", "to_dropoff", "arrived"];
export const isActive = (d: Drop) => ACTIVE.includes(d.status);
