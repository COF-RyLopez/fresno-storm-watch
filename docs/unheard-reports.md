# Reported, not confirmed

Ryan asked (2026-12-31) for a way to find storm problems on the ground that emergency operations may not have heard about. Command compares drivers' Waze reports with the public records it can read, and lists the ones nothing matches.

- **What is listed:** Waze reports of flooding, closed roads reported in the last 24 hours, and the kinds below. Heavy rain and unnamed weather hazards stay under Waze reports.

| Kind | When it is listed | Compared with |
|---|---|---|
| Ice, snow or hail (and freezing rain) | Always | CHP, Weather Service, Caltrans |
| Traffic signal out | Always. It can be the first sign of a power outage | CHP, PG&E and SCE outages |
| Crashes | Three or more within a mile and an hour, in bad weather. A single crash is never shown | Nothing |
| Fog | Always, small. Reports up to three miles apart are one | Nothing |
| Something on the road | Only in bad weather, small. Waze does not say what it is | CHP, Weather Service, Caltrans |

- **Bad weather** is 0.1 inch of rain there in 24 hours, or a Waze report of flooding, ice or fog within five miles.
- **Crawling traffic.** When Waze measures an unusual slowdown within half a mile, the card says how slow. Drivers really are slowing there, so the report is easier to believe.
- **Official records beside a report.** A CHP call of another kind within half a mile and two hours, such as a crash next to reported flooding, is shown on the card as support. It is never a match, and whether anyone is hurt is left out. Chain controls within three miles are shown on an ice report; Caltrans already knows then, so it is not emailed unless it is near a burn scar or a rising creek. These two ideas and sources came from Road Ops (Ryan, 2026-12-31). Caltrans' storm closures and chain controls also have marks of their own: [state-roads.md](state-roads.md).
- **How often they come** (300 site updates, Dec 28 to 31, 2026): fog in 46, a signal out in 15, ice in 6, heavy snow in 1. At most five crashes at once.
- **Several reports are one report.** The same kind within half a mile and two hours counts as one, and is never called confirmed because of the number.
- **Compared with:** CHP's live dispatch log, Weather Service local storm reports, and Caltrans closures (utility outages for a signal). A match is a record of the same kind of trouble within half a mile (one mile for the Weather Service, which rounds its places) and two hours. An ordinary traffic hazard or a crash nearby is not a match. A matched report leaves this list and stays under Waze reports.
- **What it cannot see:** Sheriff, city police and County Roads calls are not public, and the County's public closure list is out of date. So Command never says that nobody knows. Inside a city, CHP does not take the calls, and the card says so.
- **A failed check is not a "no".** The card says "Could not check". CHP sometimes sends its file with no Fresno calls at all, and that counts as failed unless the copy on Caltrans QuickMap has them. That copy is refused when it is over an hour old.
- **When Waze drops a report** it moves to a closed line for three hours, and its symbol stays on the map, faded. That does not mean the road is clear: on Dec 31, 2026, seven flooding reports each left Waze within about 45 minutes. Fog and crashes go as soon as Waze drops them. After 24 hours a report is no longer kept. If the comparison is over 45 minutes old, the list says so instead.
- **On the map** the picture says what: a car in water for flooding, a no-entry sign for a closed road, a snowflake, a struck-through signal, two cars, a cloud over fog lines, a lump on the road. The dashed lavender edge and the "?" say it is not confirmed. The diamond is the hazard shape of the NAPSG incident symbols; the pictures are ours, because NAPSG's flood symbol is a flooded house. Road names appear only when zoomed in. The same symbol is in the list and the Map key.
- **Who to ask:** Caltrans for a numbered highway, the city inside its limits, else County Roads. **Ask** opens the "Say it" window ([say-it.md](say-it.md)). Nothing is sent.
- **EOC knows** and **Not real** are kept in that browser only, because the site is public. A new driver reporting the same place puts "Not real" back on the list.
- **Privacy:** no names, remarks or free text from any source are published. If Waze publishing is turned off, this list goes too.

## Emails

One person gets them (Ryan asked for this on 2026-12-31, himself only at first), from the same Worker as the [burn scar alerts](burn-scar-alerts.md). Every email says the reports are not confirmed.

A report is worth an email when:

- it is flooding or a closed road and no public record we can read shows it, or
- two or more reports are close together (half a mile, two hours), or
- it is within two miles of a burn scar, or within a mile of a creek forecast to pass its action stage. Fog is left out.

New reports share one email, and each is sent once. From 10 PM to 6 AM only the burn scar and creek ones are sent; the rest come at 6 AM. A comparison over an hour old sends nothing. Of the creeks here, only Los Gatos Creek has a published action stage (checked 2026-12-31), so it is the only one that can trigger the creek rule, for its own course, Warthan Creek and Lower Los Gatos Creek.

`scripts/build-report-alerts.mjs` picks the reports at each site update and writes `report-alerts.json`; the Worker only reads it. The Worker has to be deployed again for a change to its part.

Half a mile, two hours, three hours, 24 hours and the other distances and times here are Claude's choices, not a published standard. Local news, Bluesky and Reddit are not used: news feed terms are unchecked, and the other two had nothing usable on the storm that day.

Code: `scripts/collect-unheard.mjs` (runs after Waze and rainfall in each site update), rules in `site/lib/unheard-model.js`, symbols in `site/lib/report-icon.js`, list and buttons in `command/src/report-view.ts`.
