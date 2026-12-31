# Say it

Ryan asked (2026-12-31) how someone in the EOC would tell people who are not looking at the same map. "Say it" turns what is open on the map into words: on every alert and area card, and for the whole county beside Key messages (on a phone, inside Key messages). Wording: `site/lib/say-it.js`. Window: `command/src/say-it.ts`.

- **Six parts, always in this order:** what, where, when, who says so, what to do, how to reply. A part with nothing behind it is left out, never made up.
- **Three ways to tell it:** phone or radio (names who is calling and asks for a read-back), a text message in one paragraph, and a briefing with a label on each part.
- **Places people know, whole words, clock times.** Days and units are spelled out. Our own levels ("Raised") are never used. Each burn scar has a spoken place in `site/lib/burn-scar-watch.js`: a road, a camp or the distance to a city.
- **Who is there** follows where: homes, care homes, power and roads in the area (`docs/who-affected.md`). The county version gives only customers without power.
- **Whose words they are** is always said: an official warning, the NWS rating with its issue time, or our own estimate.
- **What to do:** for an area, the requests kept for that agency in `site/data/water-contacts.json`, the same as in its email. For an alert, the first two sentences of the NWS instructions. The person can type over both. The county version starts without one, because that is a decision.
- **The heaviest rain** is read at the place that agency looks after. When it cannot be read, the words say so.
- **What was not checked** is said, including a failed alert check.
- **Call-back number:** County OES's public number, unless the person types another. It is kept until the page closes and is not stored.
- **Nothing is sent.** A person reads it over, then says it or copies it.
