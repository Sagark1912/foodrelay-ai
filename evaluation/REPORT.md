# Evaluation

Run 2026-12-31 02:20 UTC on 32 synthetic cases: 20 donor messages in English, Hindi and Kannada, and 12 full rescues of 500 meals. Things went wrong in 11 of the rescues.

| Measure | Backup rules | Adaption |
|---|---|---|
| Donation fields read correctly | 38 of 55 | 55 of 55 |
| Of those, in messages never used to correct the app | 8 of 21 | 21 of 21 |
| Fields read wrongly | 0 | 0 |
| Fields filled that weren't in the expected answer | 3 | 7 |
| Meals delivered | 5940 of 6000 | 5940 of 6000 |
| Meals unaccounted for | 0 | 0 |
| Late or overfilled deliveries | 0 | 0 |
| Decisions made by the AI | 0 of 34 | 35 of 35 |
| AI steps refused by the rules | 0 of 0 | 2 of 84 |
| Failed requests | 0 of 0 | 0 of 104 |
| Median response time | none | 1127 ms |

Adaption model: `qwen4-35b-a3b`. If a request failed, the backup rules finished that decision, and it isn't counted as made by the AI.

## How to read this

- The first Adaption run is kept in `first_run.json`. It led to three corrections: the app now rejects "no allergens" unless the donor said so, the instructions define meals and cooking time more exactly, and dish names worded differently count as right for both methods. The first 12 messages were used for that, so the 8 newer ones are the fairer test.
- The cases are invented, and small in number. They show whether the system behaves, not how it would do in a real city.
- The rules check every plan from either method, so safety limits hold for both. The AI's value is in reading messy sentences and weighing plans.
- Travel times are estimates here, so results repeat without a road service.
- No dataset-adapted model has been evaluated.

Every single result is in `results.json`.
