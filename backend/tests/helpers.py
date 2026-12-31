from foodrelay import planner, seed
from foodrelay.rescue import Rescue
from foodrelay.routing import Router


def make() -> Rescue:
    rescue = Rescue(seed.new_world("test", "2026-12-26"), Router(cache={}, online=False))
    rescue.add_donation(seed.wedding())
    return rescue


def balance(rescue: Rescue, donation_id="FR-1001") -> int:
    """Every meal of a donation: delivered, disposed of, or still in a lot."""
    w = rescue.w
    return (sum(x.meals for x in w.drops.values() if x.donation_id == donation_id and x.status == "delivered")
            + sum(d.meals for d in w.disposals if d.donation_id == donation_id)
            + sum(l.meals for l in w.lots.values() if l.donation_id == donation_id))


async def place_all(rescue: Rescue, priority="speed"):
    made = []
    for lot in list(rescue.w.lots.values()):
        if planner.unplaced(rescue.w, lot):
            plan = await planner.plan(rescue.w, lot, rescue.router, priority)
            if plan.drops:
                for x in await rescue.assign(plan):
                    rescue.ask(x)
                    made.append(x)
    return made


def run(rescue: Rescue, minutes: float, until=lambda w: False):
    for _ in range(int(minutes * 4)):
        rescue.step(.25)
        if until(rescue.w):
            return True
    return False
