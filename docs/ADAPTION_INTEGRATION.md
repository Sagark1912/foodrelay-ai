# How FoodRelay uses Adaption

## What is integrated
- **Responses API**, `client.responses.create`: every AI decision. One request per turn, with function tools.
- **Models API**, `client.models.list(type="hosted")`: picks a model when `ADAPTION_MODEL` is empty. Order tried: `qwen4-35b-a3b`, `glm-5.3-flash`, `gemma-4-31b-it`, `glm-5.2`, then whatever the account has.
- **Inference stacks**: set `ADAPTION_STACK_ID` to use `stack/<slug>` instead of a model. Optional, not set up yet.
- **Adaptive Data**: `backend/scripts/adapt_dataset.py` uploads the synthetic dataset, shows the cost, and runs it only with `--run` and a credit limit. One run finished on 60 examples, but the output wasn't usable and the app doesn't use it. No model has been trained.

Code: `backend/foodrelay/adaption.py` (the client), `llm.py` (limits and failures), `ailog.py` (the record).

## The three jobs
1. **Reading a donation** (`extract.py`). The donor's words go to Adaption with `tool_choice` forced to `extract_donation`. Code drops unusable values, and drops any temperature that isn't a number the donor said.
2. **Planning** (`agent.py`, `tools.py`). Adaption gets a snapshot of food, drivers, shelters and time. It calls `allocate_food`, which returns up to three plans that code has already checked. It chooses one with `assign_volunteer` and gives a reason.
3. **Replanning.** After a cancellation, breakdown, closure, refusal or jam, the same loop runs. Its choice becomes a proposal, shown beside the old plan. The coordinator approves it or picks another checked plan.

```mermaid
sequenceDiagram
  participant P as Person
  participant F as FoodRelay
  participant A as Adaption
  P->>F: driver cancels
  F->>A: responses.create (snapshot, tools)
  A->>F: function_call allocate_food
  F->>F: compare only safe, possible plans
  F->>A: function_call_output (plans)
  A->>F: function_call assign_volunteer (plan, reason)
  F->>F: check every limit and the reason
  F->>P: old plan beside new plan
  P->>F: approve, or pick another
  F->>F: check again, then ask drivers and shelters
```

## Limits on the AI
- It is offered at most six tools. None can approve food, extend a deadline or mark a delivery as done.
- At most 5 turns per decision, 25 decisions per visitor and `ADAPTION_DAILY_REQUESTS` a day.
- A reason that names the wrong shelter, or a number that isn't in the plan, is replaced by a plain factual one. Shelter names are recognised in English letters only.
- Donor text is data. Even if it contains instructions, the only tool available while reading it is the form.

## When Adaption can't answer
The SDK retries twice, then the backup rules finish with the same tools and the screen says so. Groq or Gemini never step in unless `OTHER_AI_FALLBACK=1`, and any request they answer is listed under their own name.

One exception is speech: browsers without built-in speech recognition send the recording to Groq's Whisper to become text, if `GROQ_API_KEY` is set. Adaption still reads that text.

## What is recorded
Time, model, job, success, duration, tokens and response id. Never prompts, answers, names or keys. Approvals store the options' numbers and which one a person chose, without names or places.

## Why Adaption, and what stops without it
One API gives the tool calling this needs, models suited to Indian languages, and a route from real feedback to an adapted dataset. Without it, whole-sentence donations in eight languages become short typed answers, and plans come from fixed rules that can't weigh one situation against another.
