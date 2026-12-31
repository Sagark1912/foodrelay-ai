# Adaptive Data run, reviewed 31 December 2026

All 60 synthetic examples were processed. Adaption's own quality score rose from 5.0 (C) to 7.1 (B).

**We don't use the result.** The app needs short, exact JSON, and only 3 of the 60 rewritten answers are valid JSON, with field names the app doesn't use. The rest are prose. One donor message, "enough bisi bele bath for 100 people" in Kannada, became a recipe. Some answers also argue against plans that the app had already checked.

The likely cause is ours: the examples didn't state the required answer format inside each prompt. The next run should include it. Until then the app uses no adapted data, and no model has been trained.

The raw output is in `adapted_examples.jsonl`. We read a sample of it and checked the format of every row.
