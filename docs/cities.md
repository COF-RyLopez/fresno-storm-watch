# Cities in Command

One panel for each of the fifteen cities: what is heading its way, what the city has posted, and a briefing to copy.

## Where cities appear

There is no Cities button in the layer row. A city opens from search, its name on the map, **Cities** in the closed Explore list, or the "Cities affected" line in an NWS alert. A city record is in `feeds.reference` with the id `city:` plus its Census id, so `select("city:0614274")` opens Coalinga.

A city stands out (orange, first in the list) only for something the other cities do not share: an alert that does not cover all fifteen, or a creek forecast past a level its publisher set. If the alert or creek check is missing or failed, the city says so and is never shown as quiet.

## Where the numbers come from (`site/lib/city-model.js`)

- Rain and gusts: the NWS forecast grid cell at the city center, through the last alert's end, or 72 hours. The cell loads when the city is opened. A total with a missing period is not shown.
- Alerts (`cityAlerts`): **never matched by one point.** The city center is only for rain and wind.
  - An alert with its own shape, such as a flash flood warning, is tested against the city's real outline. Any overlap counts, and the city says "covers part of" or "covers".
  - An alert sent for forecast zones reaches a city through every zone that holds a piece of it (`zone` and `also`), and is always called approximate. When that piece is under 1% of the city it is named as "only the edge" and does not make the city stand out.
  - An alert with no usable shape or known zone, or one that arrives before the city outlines, is named as not mapped yet. It is never dropped, and "No NWS alert covers the city" is never said beside it.
  - The panel, the affected-cities list, the copied briefing and the PDF all read this one match. Ryan found the gap on 2026-12-30 with a made-up warning over the edge of Fresno; that is now a test.
- Creeks: the forecast points listed for the city. Only Los Gatos Creek (LGCC1) publishes an action stage today. It also marks Huron, which is downstream, and the panel says the gauge is upstream.
- Sandbags: active sites on the County list whose address is in the city.

## City websites (`npm run collect:city-posts`)

Writes `city-posts-latest.json`: titles, dates and links only. Each city is asked at most about every 30 minutes. A failure keeps the last good items and their check time.

- Alert page and news: Coalinga, Kerman, Kingsburg, Parlier, Sanger.
- News only, storm words: Clovis, Fresno, Huron, Orange Cove, Selma.
- Not read: Reedley, Fowler and Mendota turn automated readers away. Firebaugh's feed stopped in 2020 and San Joaquin's is empty. Do not work around a block.

How a real alert looks in the alert feeds has not been seen: all five were empty when this was built, during a Flood Watch.

## Facebook

Some cities post sandbag details only there. Facebook does not allow automated collection, so Command shows Facebook's own Page box and never reads the posts. The box loads only when the reader opens that section. It is offered for the seven pages that showed posts to a signed-out visitor on 2026-12-29; the others are links.

## Status PDF (`site/lib/city-sheet.js`, `command/src/city-pdf.ts`)

Ryan (2026-12-30) wanted the city status form to come with our observations and weather already on it. **Make status PDF** in a city's panel saves one page for that city; the same button in the Cities list saves all fifteen in one file. A person checks it and emails it.

- **What we see now** is only what falls inside the city's outline: power outage areas, storm calls and Waze reports, County road records and creek sensors, plus measured rain at the city center and the city's creek gauges.
- A source with nothing inside the city is listed as "nothing found", with a line saying the city may know more. A source that failed or is over two hours old is listed as "could not be checked". Neither is ever left out.
- **What to watch** uses the same numbers as the panel, plus any area to watch that names the city.
- The pictures (county rain map, the city's rain every six hours, and its creek when that is past a published stage) are the agency reports' own, from `site/lib/report-picture.js`. A picture whose data failed says so. On a page too full to hold them they are left out, because every number is also in the text.
- **What we need from the city** is boxes the city types into. The questions are a draft that County OES has not agreed to yet. They are in `QUESTIONS`.
- The file is made in the browser. Nothing is sent or stored, and a filled-in sheet must never be put in this repository or on the site.
- The heading, "as of" time, link and closing lines match the agency reports.

## Not here on purpose

This site is public. City contacts, staffing, resource requests, unannounced shelters and what a city tells the EOC do not belong in this repository or panel.
