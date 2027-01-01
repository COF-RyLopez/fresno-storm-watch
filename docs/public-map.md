# Public information map

Ryan asked (2026-12-31) for a large map the EOC can print for press releases. **Print map** sits beside "Say it" in a storm, inside Key messages on a phone, and in Views at any time. It opens the sheet as it will print, with words to change, a paper size, **Make PDF** and **Save picture**. Nothing is sent or stored.

Layout and wording: `site/lib/public-map.js`. Window: `command/src/public-map.ts`. PDF: `command/src/public-map-pdf.ts`.

- **It is for the public.** Official NWS alerts, NOAA's three-day rain forecast and burn scars. Our own risk levels, home counts, power, closures and Waze stay off it.
- **Standards.** The NWCG Public Information Map (PMS 936): scale, title, author, north arrow, date and time, legend, source, latitude and longitude marks, datum. Alert symbols are the NAPSG Foundation's (CC BY 4.0, credited on the sheet).
- **One sheet, one drawing.** The layout is a list of shapes and words at 48 by 36 inches. The screen and the PDF both draw that list, so what is approved is what prints. Smaller paper gets the same sheet, fitted and centred. The words beside the map print at 10 points or more on letter paper; the sources and the longest legend lines can be a little smaller.
- **DRAFT stays on** until someone types who prepared it and who approved it, then ticks the box. Changing any word puts it back.
- **It cannot print** while the alerts could not be checked, after they changed under an open window (Update map reads them again), or when words do not fit. A missing rain forecast is said on the sheet.
- **A file is what was reviewed.** Making one takes seconds. The map, words, approval and paper are locked when it starts, and everything is compared again in the same step as the download (`command/src/reviewed-export.ts`). If an alert, a word, the approval or the paper changed, or the window was closed, the file is thrown away and the map needs a new approval. Ryan found the gap in PR #258 on 2026-12-31.
- **Where an alert is.** Its own outline, or its forecast zones joined. "Rest of the county" and "all of the county" are used only when at least 95% of that land is covered, and such an alert gets no line. Four kinds of alert are drawn; any more are named beside the map as not on it. The two most serious get a card.
- **Rain is hidden under a snow warning**, because the forecast counts snow as the water in it. The legend says so.
- **What to do** and the plain descriptions are our draft words, not the County's or NWS's. A person approves them each time.
- **Phone numbers.** 511 is for state highways. The two County numbers were read on the County's "Reporting a Road Hazard" page on 2026-12-31. The code opens the County emergency page; fresnocountyemergency.com forwards to the same page.

## Still parts

`node --use-system-ca scripts/build-print-map.mjs` writes `site/data/print-map.json` (county lines, roads, lakes, rivers) and `site/assets/print-map/relief.png`. Rerun it when the projection in `public-map.js` changes. The lettering is Source Sans 3, cut to Western letters and renamed as its licence asks (`site/assets/print-map/LICENSE.md`).

Not tested: printing on the EOC's plotter.
