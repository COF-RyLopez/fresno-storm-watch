# Satellite-observed water

Command's Map key has **Satellite-observed water**: where Sentinel-1 radar saw water outside its usual places on the latest
visit, plus a replay of Tulare Lake's 2023 return. It is a check to hold against forecasts after the fact, not live tracking.

- **Source:** [Copernicus Global Flood Monitoring](https://global-flood.emergency.copernicus.eu/) (GFM), read from the public EODC
  catalogue (`stac.eodc.eu`, collection GFM, no account needed). 20 m pixels, read at 40 m. In December 2026 maps appeared 2 to 4
  hours after each pass.
- **Live file:** `scripts/collect-satellite-water.py` runs with every Pages deploy and rebuilds only when a new pass pair is out.
- **Replay files:** `site/data/satellite-water-2023/`, built once by `scripts/build-satellite-water-replay.py` with the same rules.

## Visits

Two satellites (S1C and S1D) repeat each track every six days. Two tracks each cover nearly all of the valley floor: about 5:58 PM
and, twelve hours later, 5:58 AM Pacific standard time. Other tracks see only one side of the county and are not used. A pass can
be missing (December 18, 2026 had no morning image), and then the previous pair stays up with its own time. In 2023 only one
satellite was working, so visits were 12 days apart.

## Why raw GFM is not shown

Dry, smooth farm fields look like water to radar. On September 19 to October 13, 2026, with no flood, GFM called 5,900 to 15,800
acres of Fresno County flooded on each valley pass. On the two passes checked against clear Sentinel-2 optical images, 1 to 2% of
that was water. So a place is drawn only when:

1. the evening pass and the next morning's pass, which look from opposite sides, both call it flooded, and
2. it is part of a patch of at least 10 acres.

Places that were already called flooded 12 to 40 days earlier are drawn in gray as "standing water or bare field". What is left
in blue on those dry dates was 600 to 900 acres in Fresno County, so a small blue total is normal and not a flood by itself.

## Check against 2023

| Check | Result |
|---|---|
| Drawn water on the lakebed that optical images also call water (April 7, June 18, July 12) | 99% |
| Optical open water on the lakebed that the layer draws, same dates | 85 to 92% |
| Peak newly seen water, three counties | 71,700 acres, June 18 |
| State (DWR) map, week ending June 18 | 108,000 acres |

The optical images were 1 to 2 days from the radar passes. The state's number is higher because it counts shallow water and
ponds that are normally wet, and because radar misses water under crops and along levees.

Known misses: on June 6, 2023 the evening pass lost most of the lake, probably because wind roughened the water. That date is left
out of the replay. The live layer says so when its two passes disagree by more than half. Radar cannot judge many city blocks, orchards
and steep ground at all, and floods that rise and drain between visits are never seen.
