# Dataset

All of it is invented. Nothing comes from a real donor.

- `foodrelay_rescue_examples.jsonl`: 60 examples. 14 donor messages in English, Hindi and Kannada, written by hand, and 46 planning situations made by the simulator, with the plan that the written policy picks: most need first, unless time is short or the food is stranded.
- `foodrelay_evaluation_cases.jsonl`: 32 separate cases, never used as examples. The same file is in `evaluation/cases.jsonl`.

Columns: `prompt`, `context`, `completion`, plus `id`, `kind` and `synthetic`. Rebuild with `python backend/scripts/make_dataset.py`. The planning answers show our policy, not proof of the best choice.
