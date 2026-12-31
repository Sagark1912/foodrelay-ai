"""Sample network in Mysuru. Places are real streets; every organisation and person is invented."""
from __future__ import annotations

from .models import Donation, Donor, Processor, Recipient, Volunteer, World

DONORS = [
    Donor(id="hall", name="Palace Road Wedding Hall", kind="Wedding hall", area="Agrahara", lat=12.3010, lng=76.6490, registration="DEMO-KA-1001"),
    Donor(id="canteen", name="Vijayanagar College Canteen", kind="College canteen", area="Vijayanagar", lat=12.3330, lng=76.6120, registration="DEMO-KA-1002"),
    Donor(id="restaurant", name="Sayyaji Rao Road Restaurant", kind="Restaurant", area="Devaraja Mohalla", lat=12.3130, lng=76.6530, registration="DEMO-KA-1003"),
]
RECIPIENTS = [
    Recipient(id="nazarbad", name="Nazarbad Shelter", area="Nazarbad", lat=12.3075, lng=76.6680, registration="DEMO-KA-2001", capacity=200, people=210, unmet_meals=90, days_since_last=3, stretch=0),
    Recipient(id="gokulam", name="Gokulam Community Kitchen", area="Gokulam", lat=12.3320, lng=76.6290, registration="DEMO-KA-2002", capacity=180, people=230, unmet_meals=260, days_since_last=9, stretch=60),
    Recipient(id="vidyaranyapuram", name="Vidyaranyapuram Shelter", area="Vidyaranyapuram", lat=12.2830, lng=76.6480, registration="DEMO-KA-2003", capacity=120, people=120, unmet_meals=40, days_since_last=1, stretch=20),
    Recipient(id="siddhartha", name="Siddhartha Layout Day Centre", area="Siddhartha Layout", lat=12.3030, lng=76.6830, registration="DEMO-KA-2004", capacity=150, people=160, unmet_meals=150, days_since_last=6, stretch=25),
    Recipient(id="kuvempunagar", name="Kuvempunagar Children's Home", area="Kuvempunagar", lat=12.2880, lng=76.6270, registration="DEMO-KA-2005", capacity=80, people=85, unmet_meals=60, days_since_last=5, avoids=["nuts"]),
    Recipient(id="bannimantap", name="Bannimantap Night Shelter", area="Bannimantap", lat=12.3390, lng=76.6560, registration="DEMO-KA-2006", capacity=140, people=150, opens_at=1080, unmet_meals=310, days_since_last=11),
]
VOLUNTEERS = [
    Volunteer(id="ravi", name="Ravi", area="Lakshmipuram", lat=12.3000, lng=76.6400, vehicle="Van", capacity=220),
    Volunteer(id="asha", name="Asha", area="Saraswathipuram", lat=12.3010, lng=76.6290, vehicle="Auto", capacity=130),
    Volunteer(id="imran", name="Imran", area="Udayagiri", lat=12.3230, lng=76.6740, vehicle="Van", capacity=200),
    Volunteer(id="divya", name="Divya", area="Jayalakshmipuram", lat=12.3190, lng=76.6290, vehicle="Car", capacity=90),
    Volunteer(id="joseph", name="Joseph", area="Ittigegud", lat=12.3000, lng=76.6690, vehicle="Auto", capacity=130),
    Volunteer(id="kiran", name="Kiran", area="Yadavagiri", lat=12.3250, lng=76.6420, vehicle="Car", capacity=100),
    Volunteer(id="meena", name="Meena", area="Ramakrishnanagar", lat=12.2830, lng=76.6170, vehicle="Scooter", capacity=40, checklist_ok=False),
]
PROCESSORS = [
    Processor(id="biogas", name="Kesare Biogas Unit", kind="biogas", area="Kesare", lat=12.3450, lng=76.6680),
    Processor(id="compost", name="Vidyaranyapuram Compost Yard", kind="compost", area="Vidyaranyapuram", lat=12.2740, lng=76.6500),
]


def wedding() -> Donation:
    return Donation(
        id="FR-1001", donor_id="hall", item="Vegetable pulao", batch="LUNCH-A", meals=500, veg=True,
        allergens=["nuts"], allergens_known=True, prepared_at=690, storage="hot", temp_c=67.5, unserved=True,
        packed=True, away_from_waste=True, created_at=838)


def new_world(id: str, date: str) -> World:
    def table(rows):
        return {r.id: r.model_copy(deep=True) for r in rows}
    return World(id=id, date=date, seq=100, donors=table(DONORS), recipients=table(RECIPIENTS),
                 volunteers=table(VOLUNTEERS), processors=table(PROCESSORS))
