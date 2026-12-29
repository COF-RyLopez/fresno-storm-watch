# CNRFC basin rain and freezing level for Fresno creeks

Details for a creek shows how much rain CNRFC expects over the basin above that point and how high the freezing level is, so it is clear
whether the high ground gets rain or snow. Rain on high ground runs off right away; snow does not.

## Sources

`scripts/collect-basin-rain.mjs` runs with each scheduled Pages build and reads three public CNRFC files:

- `data/cnrfc_qpf.csv`: basin average rain in 6-hour blocks for 6 days.
- `awipsProducts/RNOHD0RSA.php`: freezing levels every 6 hours for days 1 to 3. A block takes the lower of its two ends.
- `awipsProducts/RNOHD6RSA.php`: one freezing level a day for days 1 to 6, used after day 3.

The text products repeat the rain. A freezing level is used only when that rain matches the table, so two issues are never mixed.
A failed check keeps the last good forecast, which leaves the screen 30 hours after CNRFC issued it.

## Rain or snow

Snow usually falls to about 1,000 ft below the freezing level. `site/lib/basin-rain-model.js` holds the share of each basin above each
height, and Command compares that with the lowest freezing level during the wet blocks (0.05 in or more) of the next 3 days.
The 1,000 ft is a rule of thumb. In heavy rain, snow can fall lower.

Basin outlines are the USGS NLDI upstream basins at each gauge; heights are USGS 3DEP, sampled every 150 to 300 ft on 2026-12-29. The
outline areas agree with the USGS drainage areas: Mill Creek 128 and 127 square miles, Los Gatos 96 and 95.8, Panoche 311 and 305.

## Limits

- Display only. It never changes a creek's status, its place in the list, or an alert.
- The rain is an average over the basin. The existing "Rain forecast · 72 h" is NWS's amount at the gauge itself, so the two differ.
- For Los Gatos Creek at El Dorado Avenue, CNRFC's rain area may cover only the lower part of the basin, below the two upstream points.
  CNRFC does not say, and its amounts are lower than both.
