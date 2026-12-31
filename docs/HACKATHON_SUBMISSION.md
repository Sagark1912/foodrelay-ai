# Submission text

**Title:** FoodRelay AI

**One line:** An Adaption-powered agent that finishes a food rescue when the driver cancels.

**Problem:** The world wasted 1.05 billion tonnes of food in 2022 while 783 million people went hungry (UNEP, 2024). Apps already match donors with shelters. Rescues fail in the hour after: the driver cancels, the van breaks down, the shelter closes, and cooked food can't wait.

**Abstract:** FoodRelay AI coordinates surplus food between kitchens, volunteer drivers and shelters. Adaption turns a cook's own words into a structured donation, compares plans that code has already checked, picks one and explains it. When something breaks, it proposes a new plan beside the old one, and a coordinator approves it. Code, not AI, decides food safety, capacity, diet and deadlines, and a named supervisor signs before food moves.

**Who it is for:** wedding halls, hotels and canteens; volunteer drivers; shelters and community kitchens; rescue coordinators.

**Features:** donations by voice or text in eight languages; safety checks citing FSSAI's 2019 regulations; plans that split food between shelters; live replanning with approval; 3D map with real Mysuru roads; phone pages; QR handover; food passport; surplus forecasts.

**What is new about it:** the AI chooses only between plans that are already safe, so it can weigh need against time without being able to overfill a shelter or miss a deadline.

**How Adaption is used:** the official Python SDK. `models.list` finds a model the account has. `responses.create` runs three jobs with function tools: reading donations, planning and replanning. If Adaption can't answer, fixed rules finish the job and the screen says so; no other AI takes its place. The Adaption Intelligence Center shows recorded requests, times and tokens.

**Technology:** Adaption Responses API, Python, FastAPI, React, TypeScript, Three.js, SQLite or Supabase, OpenStreetMap, OSRM.

**Impact:** in the demo, one cancelled driver leaves 180 of 500 meals without transport, and replanning finds them a new route. People and vehicles are simulated; no real meals have been delivered yet.

**Evaluation:** 32 synthetic cases on `qwen4-35b-a3b`. Adaption read 55 of 55 donation details correctly, against 38 for the backup rules. In eight messages neither had seen before, it was 21 of 21 against 8. Both delivered 5,940 of 6,000 meals through 12 rescues, with none late or unaccounted for, so on planning they tied.

**Next:** a pilot with real kitchens and food safety officers, accounts and permissions, WhatsApp requests, an adapted dataset from reviewed decisions, more cities.

**Links:** GitHub https://github.com/Sagark1912/foodrelay-ai · Live site https://foodrelayai.netlify.app · Video _add_

## Form answer: "How did you use Adaption in this project?"

Adaption is the core AI of FoodRelay AI. We use the official Python SDK with the Models API and the Responses API, on qwen4-35b-a3b with function calling. It powers three workflows:

1. Reading donations: it turns a cook's own words into a structured form.
2. Planning rescues: it chooses between plans that our code has already checked, weighing need, time and number of trips, and gives its reason.
3. Replanning: when a volunteer cancels, a vehicle breaks down or a shelter closes, it proposes a new plan, and a human coordinator approves it.

Code independently enforces food safety, capacity, diet and deadlines, so the AI can't overrule them. If Adaption can't answer, fixed backup rules finish the job and the screen says so.

In our synthetic tests, the app using Adaption read 55 of 55 donation details correctly, against 38 of 55 for fixed rules. All 104 requests succeeded, with a median time of about 1.1 seconds. Both methods delivered the same number of simulated meals.

We also ran Adaptive Data on 60 synthetic examples, reviewed the output and chose not to use it, because it wasn't in the format our app needs. We chose Adaption because its function calling lets us give the AI only safe choices, and because one fast model handled English, Hindi and Kannada in our tests.
