"""Everything one rescue session knows. Times are minutes after midnight on the demo day."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class Donor(BaseModel):
    id: str
    name: str
    kind: str
    area: str
    lat: float
    lng: float
    registration: str
    registration_ok: bool = True


class Recipient(BaseModel):
    id: str
    name: str
    area: str
    lat: float
    lng: float
    registration: str
    registration_ok: bool = True
    capacity: int
    people: int
    opens_at: float = 0
    closes_at: float = 1440
    veg_only: bool = False
    avoids: list[str] = Field(default_factory=list)
    open: bool = True
    closed_reason: str = ""
    unmet_meals: int = 0
    days_since_last: int = 0
    stretch: int = 0  # hidden: extra meals a simulated shelter agrees to when asked
    received: int = 0
    human_until: float = 0  # wall-clock time until which a real person is driving this phone page


class Volunteer(BaseModel):
    id: str
    name: str
    area: str
    lat: float
    lng: float
    vehicle: str
    capacity: int
    insulated: bool = True
    checklist_ok: bool = True
    status: Literal["available", "offline", "broken"] = "available"
    silent: bool = False
    no_more: bool = False  # finishing the current trip, but not taking another
    standby_for: Optional[str] = None
    human_until: float = 0


class Processor(BaseModel):
    id: str
    name: str
    kind: str
    area: str
    lat: float
    lng: float


class Check(BaseModel):
    id: str
    label: str
    ok: Optional[bool]
    detail: str
    source: str


class SafetyReport(BaseModel):
    decision: Literal["ready", "needs_info", "blocked"]
    checks: list[Check]
    deadline: Optional[float] = None
    deadline_basis: str = ""


class Donation(BaseModel):
    id: str
    donor_id: str
    item: str
    batch: str = ""
    meals: int
    veg: Optional[bool] = None
    allergens: list[str] = Field(default_factory=list)
    allergens_known: bool = False
    prepared_at: Optional[float] = None
    storage: Optional[Literal["hot", "chilled", "ambient"]] = None
    temp_c: Optional[float] = None
    unserved: Optional[bool] = None
    packed: Optional[bool] = None
    away_from_waste: Optional[bool] = None
    use_by: Optional[float] = None
    status: Literal["needs_info", "awaiting_signoff", "approved", "blocked", "closed"] = "needs_info"
    report: Optional[SafetyReport] = None
    deadline: Optional[float] = None
    signed_by: str = ""
    signed_at: Optional[float] = None
    created_at: float = 0


class Lot(BaseModel):
    """A physical pile of food in one place. Meals are never created or lost between lots."""
    id: str
    donation_id: str
    meals: int
    place: Literal["donor", "vehicle", "roadside"]
    volunteer_id: Optional[str] = None
    lat: float
    lng: float
    temp_c: Optional[float] = None
    probe_fault: bool = False
    status: Literal["open", "held", "disposal", "done"] = "open"
    hold_reason: str = ""


class RouteLeg(BaseModel):
    points: list[tuple[float, float]]
    minutes: float
    km: float
    source: Literal["road", "estimate"]


ACTIVE = ("asking", "confirmed", "to_pickup", "loading", "to_dropoff", "arrived")
CARRYING = ("to_dropoff", "arrived")


class Drop(BaseModel):
    id: str
    donation_id: str
    lot_id: str
    recipient_id: str
    volunteer_id: str
    meals: int
    status: Literal["asking", "confirmed", "to_pickup", "loading", "to_dropoff", "arrived",
                    "delivered", "cancelled"] = "asking"
    asked: bool = False
    asked_at: Optional[float] = None
    volunteer_reply: Literal["pending", "yes", "no"] = "pending"
    recipient_reply: Literal["pending", "yes", "no"] = "pending"
    after: Optional[str] = None
    in_vehicle: bool = False
    pickup_route: Optional[RouteLeg] = None
    drop_route: Optional[RouteLeg] = None
    elapsed: float = 0
    eta: float = 0
    risk_flagged: bool = False
    first_plan: bool = False
    run_id: str = ""
    replaced: bool = False  # an approved plan has taken over its meals
    token: str = ""
    picked_up_at: Optional[float] = None
    arrived_at: Optional[float] = None
    delivered_at: Optional[float] = None
    received_meals: Optional[int] = None
    received_temp: Optional[float] = None
    cancel_reason: str = ""


class Ask(BaseModel):
    """A request to a shelter for more room than it offered."""
    id: str
    recipient_id: str
    meals: int
    asked_at: float
    reply: Literal["pending", "yes", "no"] = "pending"
    agreed: int = 0


class PlanDrop(BaseModel):
    recipient_id: str
    volunteer_id: str
    meals: int
    eta: float
    spare_min: float
    after: Optional[str] = None


class Plan(BaseModel):
    id: str
    lot_id: str
    priority: str
    drops: list[PlanDrop]
    placed: int
    unplaced: int
    skipped: list[str] = Field(default_factory=list)
    drop_ids: list[str] = Field(default_factory=list)


class Proposal(BaseModel):
    """A new plan after something went wrong. Nothing moves until the coordinator approves it."""
    id: str
    run_id: str
    lot_id: str
    at: float
    trigger: str
    reason: str = ""
    by: str = "model"
    plan_id: str
    plans: list[Plan]
    options: list[dict]
    before: list[dict] = Field(default_factory=list)


class Event(BaseModel):
    id: int
    at: float
    kind: str
    who: str
    text: str
    run_id: Optional[str] = None


class Step(BaseModel):
    tool: str
    say: str
    ok: bool = True
    args: dict = Field(default_factory=dict)
    data: dict = Field(default_factory=dict)
    by: str = "model"


class AgentRun(BaseModel):
    id: str
    at: float
    trigger: str  # one line for each thing that happened
    status: Literal["running", "done"] = "running"
    by: Literal["model", "rules", "both"] = "model"
    model: str = ""
    provider: str = ""
    note: str = ""
    steps: list[Step] = Field(default_factory=list)
    summary: str = ""
    seconds: float = 0
    requests: int = 0


class Jam(BaseModel):
    lat: float
    lng: float
    radius_km: float
    factor: float
    until: float


class Reading(BaseModel):
    at: float
    donation_id: str
    lot_id: str
    temp_c: Optional[float]
    source: str


class Disposal(BaseModel):
    lot_id: str
    donation_id: str
    meals: int
    processor_id: str
    reason: str
    at: float


class World(BaseModel):
    id: str
    date: str
    clock: float = 840
    speed: float = 30
    paused: bool = False
    started: bool = False
    donors: dict[str, Donor] = Field(default_factory=dict)
    recipients: dict[str, Recipient] = Field(default_factory=dict)
    volunteers: dict[str, Volunteer] = Field(default_factory=dict)
    processors: dict[str, Processor] = Field(default_factory=dict)
    donations: dict[str, Donation] = Field(default_factory=dict)
    lots: dict[str, Lot] = Field(default_factory=dict)
    drops: dict[str, Drop] = Field(default_factory=dict)
    plans: dict[str, Plan] = Field(default_factory=dict)
    asks: dict[str, Ask] = Field(default_factory=dict)
    disposals: list[Disposal] = Field(default_factory=list)
    readings: list[Reading] = Field(default_factory=list)
    events: list[Event] = Field(default_factory=list)
    runs: list[AgentRun] = Field(default_factory=list)
    triggers: list[str] = Field(default_factory=list)
    jam: Optional[Jam] = None
    seq: int = 0
    event_seq: int = 0
    model_runs: int = 0
    trouble: int = 0
    language: str = "en"
    approval: bool = False  # a person approves every new plan after the first
    proposals: dict[str, Proposal] = Field(default_factory=dict)

    def next(self, prefix: str) -> str:
        self.seq += 1
        return f"{prefix}{self.seq}"

    def next_event(self) -> int:
        self.event_seq += 1
        return self.event_seq


def hhmm(minutes: float) -> str:
    m = int(round(minutes)) % 1440
    h, mm = divmod(m, 60)
    return f"{(h % 12) or 12}:{mm:02d} {'am' if h < 12 else 'pm'}"
