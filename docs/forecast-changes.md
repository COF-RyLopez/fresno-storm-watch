# What changed

Ryan (2026-12-30): "Do we have a live view of where weather is tracking with the right data being highlighted for us to watch or when the data changes?" Ryan chose this from a mockup.

One orange bar in the headline names the most urgent thing that got worse, and how many more there are. A tap opens that place alone, with the old and new numbers on its card. **Next change** goes to the next one. A place that changed has a ▲ beside its name on the map. When nothing got worse there is no bar.

## What counts

| Source | A change is |
| --- | --- |
| NWS alert | New, starts or ends an hour or more worse, or covers more of the County. The same alert sent again is quiet. An upgrade is a new alert. |
| Creek or river | Now expected to pass a published stage, 3 hours sooner or more, or a high 1 ft higher (2 ft where no stage is published) |
| Burn scar | A day in the next three goes up a level. The number of slopes at their limit moves every hour, so it never counts. |
| Rain | The next two days are up by half an inch and by a quarter, from the NWS forecast |
| Wind, snow | Only through an NWS alert |

These are our own choices, not NWS rules. Replayed hour by hour on the archive for December 15 to 30, 2026, as a screen that nobody had opened, the creek rules found four rises (Mill Creek once, Los Gatos Creek three times) and the rain rule two.

**A drop is never in the bar.** A creek that was on the list and falls below its stage in one forecast stays there, in gray, until the next forecast agrees (`heldCreeks`). On December 28 Los Gatos Creek fell from 5.3 ft to 4.1 ft in one forecast and was at 7.8 ft the next morning. Burn scars and alerts have no such wait: a scar leaves the list when its hourly check says so.

## Since when

Each place is compared with what this device showed when it was last opened, so small rises add up. A place never opened, or not for three days, is compared with a day ago. This is kept in the browser only (`command-forecasts-seen`). Two people, or a phone and a computer, each have their own bar.

## Where it comes from

- `scripts/build-forecast-history.mjs` writes `site/data/forecast-history.json` with each site update: four days of creek forecasts, NWS rain and burn scar levels from the `forecast-archive` branch.
- NWS alerts are not in that archive. The file keeps its own short list, read back from the published copy each time. An alert already in effect when the list began is never called new.
- An NWS alert is followed by its event number (VTEC), which stays the same when it is sent again.
- `site/lib/forecast-changes.js` holds the rules and `tests/forecast-changes.test.mjs` checks them.

If the file cannot be read, Coverage says so. Only a newly issued alert can then show in the bar.

## Not here

Storm direction and arrival times were left for later. A creek past its stage more than three days out opens its panel instead of a card, because areas to watch look 72 hours ahead.
