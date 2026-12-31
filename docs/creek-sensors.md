# County creek sensors (ToltHawk)

Command shows six of the County's own water-level sensors beside the NWS gauges. All six are already public on the
[ToltHawk dashboard](https://sensors.tolthawk.com/Dashboard/Index?regionId=48). The list, positions and alert levels are in
`site/lib/creek-sensor-model.js`; the collector never asks for any other site.

## Where readings come from

`scripts/collect-creek-sensors.mjs` runs with each scheduled Pages build:

1. **ToltHawk Open API**, when the `TOLTHAWK_TOKEN` repository secret exists. One request returns 48 hours for all six sites.
2. **ToltHawk's public ArcGIS layer**, when there is no token or the API fails. It holds one reading per site. It stopped updating on
   October 4, 2025; ToltHawk says it is working on it. A site counts only if exactly one record has its name at its known place.

Readings build up in `creek-sensors-latest.json` between runs. A failed check keeps them with their own times.

## Token

A person runs `npm run set:tolthawk-token` in their own Terminal. It asks for the login without showing the password, gets a token and
stores it as the secret, or puts it on the clipboard if the `gh` command is missing. Nothing is printed or saved. Use a separate
Organization Member login, not an administrator's. The token expires after the number of days chosen; Command then falls back to the
layer and the build log warns.

## How they are shown

- Readings over 6 hours old turn grey. After 7 days without a reading the site leaves the map and its record says so.
- Alert levels are the County's dashboard settings read on December 29, 2026, not NWS flood stages. They are copied, so a change on the
  dashboard has to be made here too.
- Stinson Weir and North Fork Rd Bridge use the same 10 and 15 ft as many other sites. Those may be defaults, so they do not color the
  gauge until someone confirms them (remove `shared`).
- A current reading at a confirmed level puts the sensor in Needs attention.
