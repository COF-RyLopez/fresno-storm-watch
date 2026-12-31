# NWS colors in Command

Ryan (2026-12-31) agreed to use the official colors only where they help someone match Command with weather.gov or an NWS briefing.

## Alerts: a small square, not the map

- NWS gives each alert its own color. They are names, not a scale: Flood Warning is lime green, which reads as safe. So the map keeps
  Command's own scheme, where red is a warning.
- A square of the NWS color sits before the alert's name on its card and at the top of its Details. An alert NWS does not list gets none.
- Table: `site/lib/nws-alert-colors.js`, copied from [weather.gov/help-map](https://www.weather.gov/help-map) on 2026-12-31. That page can
  change; read it again when NWS renames an alert.

## Rivers: the NWS flood categories

- Yellow action, orange minor, red moderate, purple major. They rise with danger. The values are the ones in the legend of
  [NWS's river gauge map service](https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/0).
- `FLOOD_COLORS` in `site/lib/river-model.js` is the one copy, except the map key in `command/src/main.ts`, which a test holds to it. Gauge cards, creek cards and river cards all use it.
- A gauge without published stages never gets one of these colors, whatever its level. That is most gauges here.
- Below a stage, or with none published, Command keeps its quieter green and blue instead of the NWS bright ones.
- **Not NWS levels**: County creek sensors use yellow for the County's first alert level and orange for a higher one. The map key says so.
- Areas to watch and lakes keep Command's own orange and red.
