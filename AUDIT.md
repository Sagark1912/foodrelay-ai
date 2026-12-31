# Audit, 31 December 2026

A backup was made before any change.

## What existed
React and Three.js website, FastAPI server, SQLite or Supabase storage, Groq models with backup rules, eight languages, 153 passing tests.

| Working | Missing for this event |
|---|---|
| Donation intake by voice or text | **Adaption** |
| Safety checks and supervisor sign-off | **Approval of new plans**; the agent changed them by itself |
| Planning, replanning, splitting loads | **A record of AI use**; only a counter |
| Phone pages, QR handover, food passport | Dataset, evaluation, submission documents |
| Forecasts and kitchen advice | Accounts and permissions |

## Problems found
- After a cancellation, confirmed people were reassigned without a person agreeing. Fixed.
- AI requests weren't recorded, so AI use couldn't be proved. Fixed.
- Anyone with a rescue's link can act as any role. Not fixed; see [limitations](docs/KNOWN_LIMITATIONS.md).
- No keys were found in the project's files.

## Priorities chosen
Adaption in donation reading, planning and replanning first; then approval, the activity page, tests, evaluation and documents. Accounts were left out because adding them on the last day would have put the working demo at risk.
