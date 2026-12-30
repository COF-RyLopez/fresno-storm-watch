# Agency reports

Ryan (2026-12-30) wanted the EOC to make a report for each responsible agency: what to watch, what we need from them, a link to the app, ready to email.

An area to watch (`docs/watch-areas.md`) has a **Write agency reports** button in its panel. It opens one email for each agency and city the area names. The reader picks the agency, unticks requests that do not apply, adds their own, then uses **Open in email** or **Copy report**.

## Rules

- **A person sends it.** Command never sends mail. The reader's own mail app opens with the subject and text filled in and the address blank.
- **No addresses or names are kept.** This site is public. What the reader types stays on the page until it is closed.
- **The County OES gets no report**, because the EOC is the one writing. If only the County is named, there is no button.
- **The numbers and the "As of" time are from when the window was opened.** They do not change while it is open. The link shows the latest.
- **The link opens the area** (`#/watch?place=…`) and carries nothing else from the page address.
- A burn scar report says the mudslide risk is our own check of forecast rain, not an official forecast or a warning.
- A failed NWS alert check is said in the email, never read as "no alerts".
- A mail link over 2,000 characters can be cut off by mail apps on Windows, so a longer report is copy only. The usual ones are under 1,800.

## Where the requests come from

`site/data/water-contacts.json`, kept by hand: `asks` on an agency are its usual requests, `asks` on an area's `bringIn` entry are for that place and come first, `cityAsks` go to every city, and `contactAsk` closes every list. They are a first draft written for this feature, not County policy, so the EOC should change them to fit. `npm run check` refuses an empty one.

Wording and layout of the email: `site/lib/agency-report.js`. Window: `command/src/agency-reports.ts`.
