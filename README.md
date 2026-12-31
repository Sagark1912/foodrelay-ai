# FoodRelay AI

**Every meal matters.** Surplus food rescue that Adaption AI plans, and plans again when people cancel.

A wedding lunch in Mysuru has 500 meals left and 90 minutes to serve them. A driver cancels. A shelter closes while the food is already on the road. FoodRelay's agent finds another way each time, or stops the food safely when there isn't one.

- **Live demo:** https://foodrelayai.netlify.app
- **Step-by-step demo and help:** https://foodrelayai.netlify.app/help
- **This is a demonstration.** Every person, shelter and donation is invented, and there are no accounts: anyone with a rescue's link can act in it.
- **Demo video:** _add your video link_

## The problem

The world wasted 1.05 billion tonnes of food in 2022 while 783 million people went hungry, and food service produced 28% of that waste ([UNEP Food Waste Index Report 2024](https://www.unep.org/en/news-and-stories/press-release/world-squanders-over-1-billion-meals-day-un-report)).

Matching donors with charities already exists. What usually has no owner is the hour after the match, when the driver cancels, the van breaks down or the shelter turns out to be full. Cooked food can't wait while someone makes phone calls.

## What FoodRelay does

| When this happens | The agent |
|---|---|
| Food is signed off | Compares plans by need, speed and number of trips, picks one, says why, and asks every driver and shelter |
| A driver cancels, or doesn't answer in 5 minutes | Proposes moving the meals to whoever can still arrive in time, and waits for the coordinator to approve |
| A vehicle breaks down with food on board | Sends other drivers to the roadside |
| A shelter closes mid-delivery | Redirects the same driver, asks other shelters for extra room, or splits the load |
| Traffic makes a delivery late | Replans it. If everything is still on time, it says so and changes nothing |
| Food leaves its safe temperature | Rules stop it at once. The agent sends it to composting or biogas, never to people or animals |

Also included: the whole app and donor intake by voice in eight languages; phone pages for drivers and shelters; QR handover; a food passport with the FSSAI record; surplus forecasts; and advice on cooking less.

### Try it

The front page is a playable introduction: break a van, tear a ticket off the rail, choose a plan yourself and compare it with the agent's, or cool the food until the rules step in. Then start a live rescue:

1. Press **Sign off and start the rescue**.
2. Break it. Pull a ticket down to tear it off, click any vehicle or shelter on the 3D map, press **Traffic jam** and click a road, or use the buttons.
3. Point at a row in the agent's plan table to see that plan drawn on the map.
4. Click a ticket and scan its code with your phone. You are now that driver. Tap **I can't make it** and watch the big screen.

![Mysuru drawn as a banana leaf, with vans carrying meals to shelters](frontend/public/share.jpg)

## Adaption

Adaption is the app's AI. With a key set, no other company's model answers for it.

| Job | What Adaption does | What code still decides |
|---|---|---|
| Read a donation | Turns a cook's words, in any of eight languages, into a form through a forced tool call | Refuses a temperature the donor didn't say, and asks for what's missing |
| Plan a rescue | Compares checked plans by need, time and trips, picks one and says why | Safety, room, diet, deadlines, and that no meal is counted twice |
| Replan | Sees what broke and proposes a new plan | Nothing changes until the coordinator approves it |

It uses the official Python SDK 0.21.0: `models.list` to choose a model the account really has, and `responses.create` with function tools. Details are in [docs/ADAPTION_INTEGRATION.md](docs/ADAPTION_INTEGRATION.md). The **Adaption AI** tab shows recorded requests, times and tokens.

**Models and APIs used:** the Responses API with function tools for every AI decision, on `qwen4-35b-a3b`; the Models API to find a model the account has; and Adaptive Data, run once on 60 synthetic examples. That output was in the wrong format, so the app [doesn't use it](datasets/ADAPTIVE_DATA_REVIEW.md). No model was trained.

**Why Adaption:** function calling lets code hand it only safe plans to choose from. One small, fast model handled English, Hindi and Kannada donations in our tests, typically answering in 1.1 seconds. And Adaptive Data gives a path from coordinators' real choices to a better dataset later.

To turn it on, set `ADAPTION_API_KEY`, then check it:

```
.venv/bin/python backend/scripts/adaption_check.py
```

On Windows use `.venv\Scripts\python`. Without Adaption, donors type short answers instead of whole sentences, and fixed rules pick every plan.

**Status:** live on `qwen4-35b-a3b` since 31 December 2026. [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) says what remains.

## Languages

English, Hindi, Kannada, Tamil, Telugu, Malayalam, Marathi and Bengali. The switch is at the top of every page, and each phone can use its own language: a volunteer can read Tamil while mission control reads English. The AI writes its reasons in mission control's language. Adding `?lang=kn` to a link opens it in Kannada.

Every sentence sits in a plain numbered text file in `frontend/src/i18n`, so a translator needs no code. `node scripts/words.mjs` lists anything missing, and `tests/test_languages.py` runs troubled rescues to prove that everything the server says can be translated. The official Schedule II record stays in English to match the form. **The translations haven't been checked by native speakers yet.**

## How the agent works

```mermaid
flowchart LR
  E[Something happens] --> S[Snapshot of food, drivers, shelters, time]
  S --> M{AI model available?}
  M -- yes --> A[AI chooses tools]
  M -- no --> B[Backup rules choose tools]
  A --> T[Tools with hard limits]
  B --> T
  T -- refused, with a reason --> A
  T --> W[Requests to drivers and shelters]
  W --> V[Backup rules check nothing was left undone]
  V --> E
```

**The AI decides** which plan to use, whom to ask for extra room, and when nothing more can be done. **Code decides** food safety, deadlines, capacity, diet, and what counts as delivered. No tool lets the AI approve food, extend a deadline or mark a delivery as done. Its reasons are checked too: if one names a shelter or a number that isn't in the plan it chose, a plain factual reason replaces it.

Tools: `allocate_food`, `assign_volunteer`, `request_confirmation`, `request_extra_capacity`, `replan_rescue`, `stop_rescue`, `check_safety_requirements`, `find_recipients`, `calculate_routes`, `monitor_delivery`, `verify_delivery`. During a rescue the AI is offered only the six or seven it needs, to stay inside free limits.

One decision usually takes two AI requests and about two seconds. If every model is busy, out of requests or wrong, the backup rules finish the job with the same tools, and the screen says who decided.

## Evaluation

32 synthetic cases, saved in [evaluation/](evaluation/REPORT.md). Adaption read 55 of 55 donation details correctly, against 38 for the backup rules. In eight messages neither had seen before, it was 21 of 21 against 8. Both delivered 5,940 of 6,000 meals through 12 rescues, with none late or unaccounted for, so on planning they tied. All 104 requests succeeded, typically in 1.1 seconds. A first run scored lower and exposed faults that were then fixed; it is kept in `evaluation/first_run.json`.

## Food safety

The checks cite FSSAI's [Recovery and Distribution of Surplus Food Regulations, 2019](https://www.fssai.gov.in/docs/food-law/regulations/Gazette_Notification_Surplus_Food_06_08_2019.pdf): registration (5(1)), unserved food (2(1)(d)), covered containers and separation from waste (Schedule I), label fields (6(3)) and the twelve-entry record (Schedule II).

Those regulations give **no time limit and no hot-holding temperature**; their only number is a refrigerator below 7 °C. So 60 °C, 5 °C, 4 hours hot and 2 hours at room temperature are this project's own policy, marked as such on screen, and a named supervisor signs before food moves. The supervisor can shorten a deadline, never extend it. A photo is never accepted as evidence.

This is a prototype, not legal or food safety advice.

## Built with

React, TypeScript, Tailwind CSS, Motion, Three.js and Leaflet; Python and FastAPI; Adaption (Responses API); Groq or Gemini only when there is no Adaption key; Supabase or SQLite; OSRM for road routes; OpenStreetMap for Mysuru's roads.

```
backend/foodrelay/
  safety.py     rules that decide whether food may move
  planner.py    who can carry what to whom, in time
  rescue.py     the world: vehicles, replies, breakdowns, handovers
  tools.py      what the agent can do, and the limits on it
  agent.py      the AI loop and the backup rules
  adaption.py   Adaption through its official SDK
  ailog.py      a record of real AI requests and human decisions
  llm.py        model order, rate limits, fallback
  extract.py    speech or text to a donation form, in eight languages
  messages.py   every sentence as a template that can be translated
  insights.py   surplus forecast and cooking advice
  session.py    one clock and one agent per visitor, live updates
frontend/src/
  city/         the 3D leaf: roads, houses, vehicles, shelters, camera
  i18n/         eight languages, one text file each
  pages/        landing page, mission control, phone pages, donor intake, passport
firmware/       ESP32 temperature probe
```

## Run it

You need Python 3.12 and Node 22. On Windows, double-click `start.bat`. Otherwise:

```
python -m venv .venv
.venv/bin/pip install -r backend/requirements-dev.txt
cd frontend && npm install && npm run build && cd ..
.venv/bin/python backend/run.py
```

Open http://localhost:8010. Copy `.env.example` to `.env` to add keys; it also runs without any. `--no-ai` uses the backup rules only. `--host 0.0.0.0` lets a phone on the same Wi-Fi open the pages.

Tests: `cd backend && python -m pytest`. They include 40 rescues with random disasters, checking that no meal is lost or invented, nothing late, cold or unsigned is delivered, no shelter is overfilled, and no vehicle is in two places.

## Put it online

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## What is real and what is sample data

- **Real:** the AI's decisions, the planning, the safety rules, the roads and the routes.
- **Scripted:** the small van scene at the top of the front page. The AI works only in the live rescue.
- **Simulated:** vehicle movement, probe temperatures, and replies from anyone whose phone page isn't open.
- **Invented:** every organisation, person, registration number and past event. Forecast accuracy is measured on that invented history, so it shows the method works, not how it would do in a real kitchen.
- **Not tested yet:** the ESP32 probe on real hardware, and Gemini as the backup model.

## Next

Real donors, shelters and food safety officers trying it; SMS or WhatsApp requests; restaurant billing systems as a surplus signal; and more cities.

Built for the Build with Adaption Hack Sprint, hosted by Adaption, Google Student Ambassador India and GDG On Campus IIMT, Meerut. The first version is from 25 December 2026; [CHANGELOG.md](CHANGELOG.md) lists what was added on 31 December, including Adaption.

Supports UN Sustainable Development Goals 2, 12 and 13.
