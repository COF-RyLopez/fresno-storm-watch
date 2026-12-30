# Cities in Command

One panel for each of the fifteen cities: what is heading its way, what the city has posted, and a briefing to copy.

## Where cities appear

There is no Cities button in the layer row. A city opens from search, its name on the map, **Cities** in the closed Explore list, or the "Cities affected" line in an NWS alert. A city record is in `feeds.reference` with the id `city:` plus its Census id, so `select("city:0614274")` opens Coalinga.

A city stands out (orange, first in the list) only for something the other cities do not share: an alert that does not cover all fifteen, or a creek forecast past a level its publisher set. If the alert or creek check is missing or failed, the city says so and is never shown as quiet.

## Where the numbers come from (`site/lib/city-model.js`)

- Rain and gusts: the NWS forecast grid cell at the city center, through the last alert's end, or 72 hours. The cell loads when the city is opened. A total with a missing period is not shown.
- Alerts: matched by the city's forecast zone, else by the alert's own outline. An alert with neither is named as not mapped yet.
- Creeks: the forecast points listed for the city. Only Los Gatos Creek (LGCC1) publishes an action level today. It also marks Huron, which is downstream, and the panel says the gauge is upstream.
- Sandbags: active sites on the County list whose address is in the city.

## City websites (`npm run collect:city-posts`)

Writes `city-posts-latest.json`: titles, dates and links only. Each city is asked at most about every 30 minutes. A failure keeps the last good items and their check time.

- Alert page and news: Coalinga, Kerman, Kingsburg, Parlier, Sanger.
- News only, storm words: Clovis, Fresno, Huron, Orange Cove, Selma.
- Not read: Reedley, Fowler and Mendota turn automated readers away. Firebaugh's feed stopped in 2020 and San Joaquin's is empty. Do not work around a block.

How a real alert looks in the alert feeds has not been seen: all five were empty when this was built, during a Flood Watch.

## Facebook

Some cities post sandbag details only there. Facebook does not allow automated collection, so Command shows Facebook's own Page box and never reads the posts. The box loads only when the reader opens that section. It is offered for the seven pages that showed posts to a signed-out visitor on 2026-12-29; the others are links.

## Not here on purpose

This site is public. City contacts, staffing, resource requests, unannounced shelters and what a city tells the EOC do not belong in this repository or panel.
