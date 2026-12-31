from foodrelay import safety
from foodrelay.models import Donation, Donor

DONOR = Donor(id="d", name="Hall", kind="event", area="x", lat=0, lng=0, registration="DEMO-KA-1")


def make(**kw):
    base = dict(id="F1", donor_id="d", item="Pulao", meals=100, veg=True, allergens_known=True,
                prepared_at=690, storage="hot", temp_c=66, unserved=True, packed=True, away_from_waste=True)
    return Donation(**{**base, **kw})


def test_complete_hot_food_is_ready_with_deadline():
    r = safety.check(make(), DONOR, 840)
    assert r.decision == "ready" and r.deadline == 930


def test_missing_answer_asks_instead_of_guessing():
    for field in ("unserved", "packed", "away_from_waste", "veg", "prepared_at", "storage", "temp_c"):
        assert safety.check(make(**{field: None}), DONOR, 840).decision == "needs_info", field


def test_served_cold_or_late_food_is_blocked():
    assert safety.check(make(unserved=False), DONOR, 840).decision == "blocked"
    assert safety.check(make(temp_c=48), DONOR, 840).decision == "blocked"
    assert safety.check(make(prepared_at=500), DONOR, 840).decision == "blocked"
    assert safety.check(make(prepared_at=900), DONOR, 840).decision == "blocked"


def test_unregistered_donor_is_blocked():
    assert safety.check(make(), DONOR.model_copy(update={"registration": "abc"}), 840).decision == "blocked"


def test_ambient_food_gets_the_short_limit_and_donor_use_by_can_only_shorten():
    assert safety.check(make(storage="ambient", temp_c=None, prepared_at=800), DONOR, 840).deadline == 920
    assert safety.check(make(use_by=900), DONOR, 840).deadline == 900
    assert safety.check(make(use_by=1200), DONOR, 840).deadline == 930


def test_probe_error_values_are_not_temperatures():
    assert safety.probe_reading(-127.0) is None and safety.probe_reading(85.0) is None
    assert safety.probe_reading(None) is None and safety.probe_reading(64.2) == 64.2


def test_house_limits_are_never_presented_as_fssai_law():
    r = safety.check(make(), DONOR, 840)
    assert "house policy" in next(c for c in r.checks if c.id == "time").source.lower()
    assert next(c for c in r.checks if c.id == "temperature").source == safety.HOUSE
