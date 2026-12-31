# FoodRelay AI: design

Entry for the Build with Adaption Hack Sprint. First written 25 December 2026, updated 31 December 2026.

## Intent
Food rescue fails after the match, not before it. Build one rescue in real depth, and make recovery from failure the thing people remember.

## What would make it a failure
- Unsafe, late or unsigned food reaching people, even once.
- An agent that only talks. Every decision must change something on screen.
- A demo that dies when the AI is busy or offline.
- Sample data passed off as real.

## Choices
| Choice | Instead of | Why |
|---|---|---|
| AI picks between plans that code has already checked | AI writes the plan itself | A model can't then overfill a shelter or miss a deadline |
| Backup rules check every AI run | Trusting the model to finish | A slow or confused model can't strand food |
| Two requests for each decision | One request for each tool | The free allowance is about 100 requests a day for each model |
| One small page each for drivers and shelters | Full dashboards for every role | People do this standing up, holding a box |
| Own time and temperature policy, labelled | Presenting them as FSSAI rules | The regulations don't contain those numbers |
| Roads drawn from OpenStreetMap data | Stock map tiles | No tile limits, and the city becomes part of the design |

## Interaction
Anything that can go wrong can be done by hand: tear a ticket, tip a shelter, block a road. Every one of those also has an ordinary button, and a flat map replaces the 3D one where there is no graphics support or by choice. People who ask their device for less motion get no camera moves, falling tickets or scripted vans.

## Look
A calm control-room dashboard: a sage backdrop around one off-white frame, a near-black icon sidebar, large light headlines with icons set into the line, pill buttons and rounded cards. Lime marks what matters now, such as time left and the plan the agent chose. Red is kept for trouble, so a calm screen has almost none. Text contrast is checked against WCAG AA.

Capsule meters show real rescue data: meals served, share of time left and shelter need. The city is still a banana leaf, the plate food is served on in Karnataka, with Mysuru's real roads as its veins. Deliveries hang from a dark rail as tickets: lime while waiting for an answer, white once agreed, pink when cancelled and sage when delivered.

Figtree sets Latin text and figures. The Anek family sets Kannada, Devanagari, Tamil, Telugu, Malayalam and Bangla.
