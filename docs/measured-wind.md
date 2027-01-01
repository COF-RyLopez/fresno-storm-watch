# Measured wind

Ryan asked (2026-12-31) for wind measured on the ground, because the Wind layer is a forecast. **Wind, Measured now** shows it for every weather station in Fresno County that reports wind.

## Source

`scripts/collect-station-wind.mjs` runs with each scheduled Pages build and reads the free NWS observation feed (`api.weather.gov`). No key. NWS says the data is open and free to use for any purpose. It carries airports, fire weather stations, volunteers and most PG&E and Southern California Edison stations. Synoptic was considered: it publishes no price, and a public map needs its written consent.

- The county's stations come from the state list, read once a day. The per-zone lists are cut short. The state list itself sometimes comes back with stations missing, so a new list only adds to the known one.
- Each run reads every station's last 24 hours. A station that fails keeps its last reading with its own time. If more than half fail, the last published file stays.
- NWS checks each reading first, which can take about 20 minutes.

## Reading it at a glance

Ryan asked (2026-12-31) for the numbers to be easier to understand on the map. The first version put a number and a place name on every station, and nearly all of them said the wind was light.

- **Light** (under 25 mph) is a small quiet dot, so a calm county looks calm.
- **Gusty** (25 or more), **Strong** (45 or more) and **Damaging** (58 or more) are discs with the number and "mph" inside, larger and warmer in color with each step. The key uses the same words.
- 58 mph is where NWS calls wind damaging. Hanford wind advisories in late 2026 called for gusts of 45 to 55 mph. An older Hanford criteria sheet starts advisories at 35, so these are not NWS categories. The 25 mph line is our choice.
- Only the highest station is named. The line under the map says the whole picture first: "Gusty at 6 of 110 stations, light at the rest."
- The forecast keeps its own colors. Discs are only for measured wind.
- **Area names step aside.** Labels such as the burn scars take their place on the map before weather numbers do. With three of them open on 2026-12-31 they hid the highest gust on a computer and every number on a phone. In this view only their outlines stay.
- **Moving lines** under the discs show which way the wind blows (Ryan, 2026-12-31). They are the HRRR forecast wind for the hour in the key, not measured, and sped up so the direction shows. Most stations report no direction with their latest gust (92 of 113 that morning), so the stations cannot draw them. The lines stay clear of the discs, stop while the map moves, and become still arrows for anyone who has asked their device for less motion. Without a current forecast there are no lines.
- A gauge with a needle was tried and dropped: at map size the number shrinks, and the needle reads as a wind direction.

## Rules

- **Now** means the last 2 hours: several mountain stations report once an hour. Every reading shows its own time.
- **No gust reported is not calm.** Such a station is an empty ring, and its card says so.
- **When most stations send no gusts**, the line says so and gives the highest steady wind, or a sent gust of 25 mph or more if that is higher. On 2026-12-31 NWS stopped passing on gusts from nearly every network at about 1:40 PM, and the line read "Light wind at all 9 stations" during a Blizzard Warning.
- **Doubtful sensors** get a question mark and a reason. They are never named as the highest, and are left out of the counts. One that is only far above its neighbors keeps its number, because a real gust on a ridge can look odd. A faulty or stuck one shows only the question mark, with the number on its card. NWS's own checks let these through:
  - under a quarter of its gusts came with a wind speed (Upper Bull at 147 mph and Upper Providence at 111 on 2026-12-31);
  - 60 mph or more, and over 2.5 times the middle one of at least three stations within 12 miles and 1,500 feet of its height;
  - no movement for 6 hours: calm, iced or blocked (Mount Tom, 8,982 feet, on 2026-12-31). Its earlier 24-hour high still counts.
  These limits are our choice (`site/lib/station-wind.js`).
- **Forecast here** is the HRRR model at the station for the next hour. One model cell is a few miles wide, so a sheltered or exposed station can differ from it for good reason.
- **Few stations stand above 8,000 feet**, where blizzard warnings often put the worst wind. No high reading there does not mean the forecast was wrong.
- The cursor reads stations only. There is nothing to read between them.
- The Wind button's tooltip, and screen readers, also get the highest gust measured in the last 2 hours. **Show it** moves the map to that station.
