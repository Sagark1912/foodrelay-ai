# Known limitations

- **The evaluation is small and invented.** On planning, Adaption tied with the backup rules; its measured gain is in reading donors' words. The last correction, about cooking time, came after the evaluation and was checked with a few real requests.
- **No accounts or passwords.** Each rescue has a private link, and anyone with the link can act in it as any role. Real use needs sign-in and permissions.
- **This is a demo network.** People, shelters and history are invented; vehicle movement and most replies are simulated. Roads are real.
- **No SMS, WhatsApp or email.** Requests appear on phone pages in the app.
- **It can't certify food as safe.** A named supervisor signs. The 60 °C and time limits are this project's policy, not FSSAI's numbers.
- **No photo upload**, on purpose: a photo can't show temperature or bacteria.
- **Translations** haven't been checked by native speakers.
- **The false-reason check** recognises shelter names only in English letters.
- **A replan of a late delivery** takes it off the old plan before approval, because that plan had already failed.
- **Adaptive Data**: one run finished on the 60 synthetic examples, but the answers were in the wrong format, so the app doesn't use them. See datasets/ADAPTIVE_DATA_REVIEW.md. No model has been trained.
- Not tested: real phones, a real microphone, the ESP32 probe, Supabase in production.
