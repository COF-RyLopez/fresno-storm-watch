# Reported, not confirmed

Ryan asked (2026-12-31) for a way to find storm problems on the ground that emergency operations may not have heard about. Command compares drivers' Waze reports with the public records it can read, and lists the ones nothing matches.

- **What is listed:** Waze reports of flooding, and closed roads reported in the last 24 hours. Other hazards stay under Waze reports.
- **Several reports are one report.** The same kind within half a mile and two hours counts as one, and is never called confirmed because of the number.
- **Compared with:** CHP's live dispatch log, Weather Service local storm reports, and Caltrans closures. A match is a record of the same kind of trouble within half a mile (one mile for the Weather Service, which rounds its places) and two hours. An ordinary traffic hazard or a crash nearby is not a match. A matched report leaves this list and stays under Waze reports.
- **What it cannot see:** Sheriff, city police and County Roads calls are not public, and the County's public closure list is out of date. So Command never says that nobody knows. Inside a city, CHP does not take the calls, and the card says so.
- **A failed check is not a "no".** The card says "Could not check". CHP sometimes sends its file with no Fresno calls at all, and that counts as failed.
- **When Waze drops a report** it moves to a closed line for three hours, and its symbol stays on the map, faded. That does not mean the road is clear: on Dec 31, 2026, seven flooding reports each left Waze within about 45 minutes. After 24 hours it is no longer kept. If the comparison is over 45 minutes old, the list says so instead.
- **On the map** the picture says what: a car in water for flooding, a no-entry sign for a closed road. The dashed lavender edge and the "?" say it is not confirmed. The diamond is the hazard shape of the NAPSG incident symbols; the pictures are ours, because NAPSG's flood symbol is a flooded house. Road names appear only when zoomed in. The same symbol is in the list and the Map key.
- **Who to ask:** Caltrans for a numbered highway, the city inside its limits, else County Roads. **Ask** opens the "Say it" window ([say-it.md](say-it.md)). Nothing is sent.
- **EOC knows** and **Not real** are kept in that browser only, because the site is public. A new driver reporting the same place puts "Not real" back on the list.
- **Privacy:** no names, remarks or free text from any source are published. If Waze publishing is turned off, this list goes too.

Half a mile, two hours, three hours and 24 hours are Claude's choices, not a published standard. Local news, Bluesky and Reddit are not used: news feed terms are unchecked, and the other two had nothing usable on the storm that day.

Code: `scripts/collect-unheard.mjs` (runs after Waze and rainfall in each site update), rules in `site/lib/unheard-model.js`, symbols in `site/lib/report-icon.js`, list and buttons in `command/src/report-view.ts`.
