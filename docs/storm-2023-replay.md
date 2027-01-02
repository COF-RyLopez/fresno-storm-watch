# March 2023 storm replay

The replay (`services/staff-command/replay/`) steps through March 7 to 15, 2023, one hour at a time, and shows only what had been published by that hour. It opens only on the staff site, after sign-in, at `/staff/replay.html` (Staff button, then March 2023 storm replay). The public site never receives it. All of it is public data, which is why it can be in this public repository; crew records and anything else private cannot.

## The rule

Every record carries two times: when it was true and when it became known. The clock uses the second one. Tests step through all 216 hours and fail if anything shows early.

| Record | Known when |
| --- | --- |
| Measured rain (NOAA MRMS, first pass, hourly) | the file's save time in NOAA's archive, 15 to 17 minutes after the hour |
| Rain forecast (NOAA HRRR, next 24 hours, every 6 hours) | the file's save time in the archive, 82 to 101 minutes after the run |
| River forecast (California Nevada River Forecast Center, hourly, 5 days) | the web server's save time for that issue |
| Warnings, watches and advisories (NWS Hanford) | issue time; later changes of outline or end time apply from the time they were made |
| Storm reports (NWS Hanford) | time the NWS bulletin went out |
| Road closures (County closure map) | time the record was created |
| Gauges (NWS MLPC1, USGS, CDEC Pine Flat) | **the reading's own hour**. First posting times are not archived |

"Show what was not known yet" adds reports that had happened but were not out. Closures are left out of that, because their start hours are blank or unreliable (one typed as 9:48 was saved as 1:48 AM).

## Limits

- No evacuations, EOC decisions or crew work. No public record gives their times.
- Closures come from the map as it reads in January 2027. A record deleted since 2023 would be missing. End dates have no hour, so a closure counts through its end day. Ten end on July 31, 2023, which looks like a fill-in date.
- The Mill Creek gauge fed 19,900 cfs at the peak. The published rating gives about 12,300 cfs for the same water level.
- "Inside a flood warning or advisory" means inside the outline at the time of the event. The county-wide Flood Watch is not counted.
- It replays the kinds of sources Storm Watch reads now. It does not test the alerts Storm Watch would have raised.

## Traps

- CDEC station `MCK` is a creek near Merced, not Fresno's Mill Creek. Use NWS `MLPC1`.
- Daylight time began on March 12, 2023.

## Rebuilding

`scripts/build-storm-2023-replay.py --cache <folder>` (needs `numpy` and `eccodes`) writes the three data files in that folder. The storm is over, so this is needed only if the page's contents change. The County closure map can change, so check the closure count after a rebuild.
