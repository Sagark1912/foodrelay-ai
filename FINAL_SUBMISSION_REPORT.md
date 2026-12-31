# Final submission report

31 December 2026, about 9:40 PM IST. Checked against the official Unstop listing.

| Official requirement | State |
|---|---|
| Actively integrates Adaption | Met. Live requests confirmed on `qwen4-35b-a3b` |
| README explains the APIs, the models, how they power the workflow and why they were chosen | Met |
| Public GitHub repository with setup instructions | Met: https://github.com/Sagark1912/foodrelay-ai |
| Live deployment link, where applicable | Met: https://foodrelayai.netlify.app, with its server on Render |
| 1 to 3 minute demo video | **Missing** |

## Tested
- 189 backend tests, TypeScript, the production build and the package security check all pass.
- A full run in a browser with real Adaption, on a local computer: planning, cancellation, replanning, approval, reading a donation, and blocking a donation with missing safety details. No request failed. The run was stopped when the last 180 meals had reached the shelter and were waiting for its scan.
- The public site, in a browser with real Adaption: planning, cancellation, replanning, approval, reading a donation, blocking incomplete food and the live test button. No request failed. That run was also stopped before the last 180 meals were confirmed.
- Bad AI answers, timeouts, rate limits and outages are covered by tests with a stand-in server. The backup rules finish the job.
- No keys in the files or in the Git history.

## Not tested
- Real phones, a real microphone and the temperature probe hardware.
- Real donors, shelters or drivers. Every result is from invented data.

## Known limits
The server is on a free plan and sleeps after about 15 minutes without visitors. The first visit then takes up to a minute, and the page says so.

No accounts or roles: anyone with a rescue's link can act in it. See [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).
