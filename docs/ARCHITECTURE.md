# Architecture

```mermaid
flowchart LR
  D[Donor] --> W[Website: React and Three.js]
  C[Coordinator] --> W
  V[Driver and shelter phones] --> W
  W <-->|requests and live updates| S[FastAPI server]
  S --> R[Rescue rules: safety, room, time]
  S --> A[Agent]
  A <-->|Responses API and tools| X[Adaption]
  A --> T[Tools with hard limits] --> R
  A -. if Adaption can't answer .-> B[Backup rules] --> T
  R --> O[OSRM road times]
  S --> DB[(SQLite or Supabase)]
  S --> L[(AI request log)]
```

## A delivery's states
`asking → confirmed → to_pickup → loading → to_dropoff → arrived → delivered`, or `cancelled` from any state before delivery. Only the shelter's scan of the driver's code moves it to `delivered`. A donation goes `needs_info → awaiting_signoff → approved → closed`, or `blocked`.

## Decisions worth knowing
- One rescue is one saved document, so every change to it is made in one step on the server.
- Plans are checked when they are made, and again when they are approved.
- While a person has something to decide, the demo clock slows down.
- The AI request log is its own small SQLite table. On a host without a disk it starts empty after each restart.
