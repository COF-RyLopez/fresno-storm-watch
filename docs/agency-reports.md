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
- **Alerts are tested against whole shapes, never one point.** A report names every flood alert that touches the area's outline, the agency's place, or any part of the city it goes to. A warning can cross an edge and miss every point (found 2026-12-30).
- **An alert that cannot be placed is named**, with "We could not tell if it covers…", never left out. That happens when it has no outline yet, when the area's or city's outline has not loaded, and for a lake, which has only a point.
- **Each alert says how sure the match is**: "Its mapped area reaches…" with the place names, or "Approximate, by forecast zone" for a watch sent to whole zones.
- A failed NWS alert check is said in the email, never read as "no alerts".
- A mail link over 2,000 characters can be cut off by mail apps on Windows, so a longer report is copy only. The usual ones are under 1,800.

- **The ask comes first**, then what we are seeing at the place that agency looks after, then one line on why them. Ryan asked for that focus on 2026-12-30.
- **"When you need it"** starts as the time the area is forecast to pass its limit, or "as soon as you can" if it already has. The reader can type over it.
- It is repeatable: any area to watch, in any storm, with the numbers of the moment it is opened. Nothing is stored between reports.

## The picture

Ryan (2026-12-30) asked for weather graphics, then for more focus on each agency. Each agency has its own picture: what we need from it at the top, a close-up of the three-day rain with its place marked, radar for the whole county, the creek level nearest it (or drainages at the USGS limit each hour), and rain at its place every six hours. A lake has no level chart. It is drawn again when a request changes, and nothing offers to send it while it does not match the words.

- **A mail link cannot carry a picture.** On a computer the reader copies the picture and pastes it into the email, or saves it. On a phone **Share** hands the words and the picture to the share sheet together. A ready-made draft file (.eml) was left out: people report that the new Outlook opens those read-only or drops what is attached.
- It is drawn from the sources, not from the map on screen, so it is the same whatever layer is open.
- A source that fails leaves its panel saying so. A period with no number shows "?", never zero. The email works without the picture.
- White background and its own rain colors, light to dark, up to 8 inches. The map's colors run the other way for a dark screen and stop at 2 inches.
- Every time has its day, because the picture may be opened tomorrow.

`site/lib/report-picture.js` draws it. `drawWeatherMap`, `drawBars` and `drawLevel` are separate, take any width and height, and return one line of words, so other sheets can use them.

## The PDF

Ryan (2026-12-30) wanted the other responsible agencies to get what the cities get, but only while risk is raised for them. So **Make PDF** sits in the same window, and there is no list of agencies to pick from on a quiet day.

It is the cities' own page (`command/src/city-pdf.ts`): what we see at the agency's place, what to watch, three small pictures, and each request with a box to type the answer in. Facts and requests are the email's. Anything that could not be read is named on the page. The file is made in the browser; nothing is sent or stored. Words: `site/lib/agency-sheet.js`.

## Which agencies an area brings in

An area can only show up if something is published to compare it with: today the Los Gatos Creek gauge (the only one here with a stage), Pine Flat and Millerton when in their flood space, and the rated burn scars. The Salt scar names only the County, because no other owner or operator there has been found in a published source, so it has no report.

## Where the requests come from

`site/data/water-contacts.json`, kept by hand: `asks` on an agency are its usual requests, `asks` on an area's `bringIn` entry are for that place and come first, `cityAsks` go to every city, and `contactAsk` closes every list. They are a first draft written for this feature, not County policy, so the EOC should change them to fit. `npm run check` refuses an empty one.

An agency's place is `spot` (`name`, `at` as longitude and latitude, and `gauge` when a creek point other than the area's own is nearer), on the agency or on an area's `bringIn` entry. A city's place is its center, with an optional `gauge` on the area's city. Without a place, the report uses the area itself. A creek point with no published flood level says so.

Wording and layout of the email: `site/lib/agency-report.js`. Window: `command/src/agency-reports.ts`.
