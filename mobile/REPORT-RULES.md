# Report rules for the field apps

Both field apps follow these. The iPhone app is in `mobile/ios`; the Android app is not started. Everything here is practice, with made-up data.

- A report is saved on the phone before anything is sent. If it can't be saved, the form stays open with the words still in it.
- A saved report never changes. A correction is a new entry whose `about` is the first one's `id`. A check-out's `about` is its check-in.
- The phone makes the `id`. Sending the same `id` again must leave one copy, because an answer can get lost after the report arrives.
- A report has arrived only when its words and every photo have, and each photo matches its SHA-256 `fingerprint`.
- The phone signs the exact bytes it saved with a P-256 key kept in its security chip. Those bytes are sent as they are.
- Times are milliseconds since 1970. `recorded` is the phone's clock. The receiver adds its own arrival time.
- A field report needs a `hazard`, and a photo or some words. `passable` is only for roads, trees, slides and power lines.
- `place.accuracy` is in metres, and is missing when the person placed the pin. `facing` is degrees from true north, only for photos taken in the app.
- Anything the phone suggests is offered, never filled in on its own. `draftedByPhone` is true when the person kept those words.
- Nothing is sent to an outside AI. Photo reading, dictation and measuring all run on the phone.
