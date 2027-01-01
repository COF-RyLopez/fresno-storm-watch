# Caltrans storm closures and chain controls

Ryan asked (2026-12-31) for Caltrans' own closures and chain controls on Command's map. Until then they were only used to check drivers' Waze reports ([unheard-reports.md](unheard-reports.md)).

- **Source:** the two files behind Caltrans QuickMap, lane closures (`lcs2way.kml`) and chain controls (`cc.kml`), read at each site update. Road Ops reads the same closures.
- **Which closures:** state highways in the county or within two miles of it, when Caltrans' reason is a storm, flood, slide, snow, washout, weather or an emergency. Left out: planned work, winter gates that shut every year, ramps, side streets, and a single lane closed for repairs.
- **Chain controls:** one entry for each highway, with the strictest level posted on it. Caltrans posts them at places along the road, listed in order of distance from Fresno, so the first is the one a driver from the Valley meets.
- **On the map:** a square sign with an unbroken edge, because these are official. A no-entry sign for a closed highway, a barred lane for a lane closed or one-way traffic, a tire with chains for chain controls. Each highway has one mark; opening a chain control shows every posted place. A closure is drawn as a line only when Caltrans gives its course.
- **In the list:** under "State highways" in Needs attention, and under Roads in the filter.
- **A passed end time is not the end.** When Caltrans still lists a closure after its expected end, it stays, and the card says so.
- **A failed check is not an open road.** A list keeps its last entries for 45 minutes, then they go and the list says which one could not be checked. A file whose newest entry is over an hour old is refused. County roads are not in these files.

The two miles, one hour and 45 minutes are Claude's choices. Code: `scripts/collect-state-roads.mjs`, `site/lib/state-roads-model.js`, symbols in `site/lib/report-icon.js`, list in `command/src/state-road-view.ts`.
