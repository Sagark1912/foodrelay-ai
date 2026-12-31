# Status, 31 December 2026

| Part | State |
|---|---|
| Adaption client, donation reading, planning, replanning | Done. Live on `qwen4-35b-a3b` |
| Coordinator approval, old plan beside new | Done |
| Adaption Intelligence Center | Done, showing real requests |
| Safety, room, diet and deadline checks | Done |
| Evaluation | Done for both. See evaluation/REPORT.md |
| Adaptive Data | Ran on 60 examples. Reviewed and **not used**; see datasets/ADAPTIVE_DATA_REVIEW.md |
| Inference stack | Supported by a setting. Not set up |
| Accounts, roles, photo upload, SMS, dark mode | Not built |
| Public repository | Done: https://github.com/Sagark1912/foodrelay-ai |
| Website | Live: https://foodrelayai.netlify.app |
| API server on Render | **Not online yet**, so live rescues don't start on the public site |
| Demo video | **Not recorded yet** |
| ESP32 temperature probe | Code written, **never tested on hardware** |

## To repeat the checks
1. `.venv\Scripts\python backend\scripts\adaption_check.py`
2. `.venv\Scripts\python backend\scripts\evaluate.py --adaption` (about 60 requests, several minutes)
3. `.venv\Scripts\python backend\scripts\adapt_dataset.py` (shows the cost, spends nothing)
