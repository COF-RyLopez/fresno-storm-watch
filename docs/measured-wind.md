# Measured wind

Ryan asked (2026-12-31) for wind measured on the ground, because the Wind layer is a forecast. **Wind, Measured now** shows it for every weather station in Fresno County that reports wind.

## Source

`scripts/collect-station-wind.mjs` runs with each scheduled Pages build and reads the free NWS observation feed (`api.weather.gov`). No key. NWS says the data is open and free to use for any purpose. It carries airports, fire weather stations, volunteers and most PG&E and Southern California Edison stations. Synoptic was considered: it publishes no price, and a public map needs its written consent.

- The county's stations come from the state list, read once a day. The per-zone lists are cut short. The state list itself sometimes comes back with stations missing, so a new list only adds to the known one.
- Each run reads every station's last 24 hours. A station that fails keeps its last reading with its own time. If more than half fail, the last published file stays.
- NWS checks each reading first, which can take about 20 minutes.

## Rules

- **Now** means the last 2 hours: several mountain stations report once an hour. Every reading shows its own time.
- **No gust reported is not calm.** Such a station is a gray dot, and its card says so.
- **Doubtful sensors** get a question mark and a reason. They are never named as the highest, but their numbers stay visible, because a real gust on a ridge can look odd. NWS's own checks let these through:
  - under a quarter of its gusts came with a wind speed (Upper Bull at 147 mph and Upper Providence at 111 on 2026-12-31);
  - 60 mph or more, and over 2.5 times the middle one of at least three stations within 12 miles and 1,500 feet of its height;
  - no movement for 6 hours: calm, iced or blocked (Mount Tom, 8,982 feet, on 2026-12-31). Its earlier 24-hour high still counts.
  These limits are our choice (`site/lib/station-wind.js`).
- **Forecast here** is the HRRR model at the station for the next hour. One model cell is a few miles wide, so a sheltered or exposed station can differ from it for good reason.
- **Few stations stand above 8,000 feet**, where blizzard warnings often put the worst wind. No high reading there does not mean the forecast was wrong.
- The cursor reads stations only. There is nothing to read between them.
- The Wind button's tooltip, and screen readers, also get the highest gust measured in the last 2 hours. **Show it** moves the map to that station.
