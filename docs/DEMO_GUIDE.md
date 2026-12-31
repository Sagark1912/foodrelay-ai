# Three-minute demo

Record at 1440 × 900 and turn the sound on with the speaker button. Set the speed to 30×. Have a phone ready, signed in to nothing. Do one full practice run first, then start a new rescue for the recording.

| Time | On screen | Say |
|---|---|---|
| 0:00 | The front page. Click a moving van as you say "cancels" | "A wedding lunch in Mysuru has 500 meals left. They must be eaten by 3:30. Apps already match donors with shelters. But what happens when the driver cancels? FoodRelay is an agent that finishes the rescue." |
| 0:15 | The safety checks, then **Sign off** | "The AI can't approve food. A named supervisor signs, against FSSAI's surplus food rules." |
| 0:25 | Tickets drop. Point at each row of the plan table so the plans draw themselves on the map | "It compared the plans and chose the one that reaches the shelter in greatest need. This is its reason, in its own words." |
| 0:45 | Click a ticket, scan the code, show the phone | "I'm now Ravi, one of the drivers." |
| 0:55 | On the phone: **I can't make it**. Back to the big screen | "Watch the rail. My ticket falls, and in about two seconds the agent has a new plan. I approve it, and those meals move to other drivers." |
| 1:20 | When food is on the road: click a shelter on the map, then **Close this shelter**. Its bowl turns over | "Harder. This shelter closed while the van was on its way. The agent redirects the van, and if there isn't enough room, it asks other shelters to take more." |
| 1:50 | **Food goes cold** | "This box dropped below 60 degrees. The rules stop it at once, and the AI can't overrule them. It goes to biogas, not to people." |
| 2:10 | The driver's QR code, then the shelter confirming | "Nothing counts as delivered until the shelter scans the box." |
| 2:20 | Food passport | "Every donation leaves the twelve-entry record that FSSAI asks for." |
| 2:30 | Donate page, speak one sentence in Kannada | "Donors just talk, in the language they cook in." |
| 2:38 | Switch the language to Kannada, then Tamil, on mission control | "And the whole system works in eight languages, including the AI's own reasons." |
| 2:44 | Prevent waste | "It also forecasts surplus, and tells kitchens how much less to cook." |
| 2:50 | Mission control, the finish card and falling petals | "If the AI goes down, backup rules finish the job. FoodRelay AI: rescue food before time runs out." |

If something differs on the day, describe what is on screen. The AI doesn't always choose the same plan.

## Questions judges may ask

- **Is this just a dashboard?** No. Turn on `--no-ai` and compare. The AI chooses between plans, decides whom to ask, and reacts to refusals; the log shows each tool call.
- **What if the AI is wrong?** It can only use tools, and every tool checks safety, room, diet and time again before acting.
- **Is the data real?** Roads and routes are. People, shelters and past events are samples.
- **Why not let AI judge food from a photo?** A photo can't show temperature or bacteria.
- **What did you find hard?** Free AI limits. One decision went from five requests to two by returning every plan in one call.
