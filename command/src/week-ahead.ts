import type { ModuleLoader, Modules } from "./module-contracts.ts";

type Source = Modules["week-ahead"];
type View = Source["WEEK_VIEWS"][number];
const REFRESH = 15 * 60000, BRIEFING = "https://www.weather.gov/media/hnx/smokeImages/partneremail.pdf";

/** Seven days of the NWS Hanford forecast in the layout of its storm briefings. Loaded only when opened; while it stays
 *  open it refreshes with the forecast. Rules for values live in site/lib/week-ahead.js. */
export function createWeekAhead({ moduleAt, county, host }: { moduleAt: ModuleLoader; county: Promise<any>; host: HTMLElement }) {
  const make = (tag: string, value = "", className = "") => {
    const n = document.createElement(tag); n.textContent = value; if (className) n.className = className; return n;
  };
  const dialog = document.createElement("calcite-dialog") as HTMLElement & { open: boolean };
  dialog.id = "week-ahead"; dialog.setAttribute("modal", ""); dialog.setAttribute("heading", "Week ahead"); dialog.setAttribute("heading-level", "2");
  dialog.setAttribute("description", "NWS Hanford forecast for Fresno County, in six-hour blocks");
  const views = document.createElement("calcite-segmented-control") as HTMLElement & { value: string };
  views.setAttribute("label-text", "Forecast"); views.className = "week-views";
  const peak = make("p", "", "week-peak"), note = make("p", "", "week-note"), scroll = make("div", "", "week-scroll"), outlooks = make("div", "", "week-outlooks"), source = make("p", "", "week-note");
  peak.setAttribute("role", "status");
  scroll.tabIndex = 0; scroll.setAttribute("role", "region"); scroll.setAttribute("aria-label", "Forecast table, scrolls sideways");
  dialog.append(views, peak, scroll, note, outlooks, source);
  host.append(dialog);

  let lib: Source | null = null, week: any[] | null = null, view = "rain", checked = 0;
  let request: AbortController | null = null, timer: ReturnType<typeof setTimeout> | undefined;

  function drawTable() {
    if (!lib || !week) return;
    const shown = lib.WEEK_VIEWS.find(v => v.id === view) as View, table = lib.weekTable(week, shown);
    peak.textContent = table.peak;
    // Native table: calcite-table 5.1 cannot keep the place names and hours in sight while it scrolls.
    const grid = make("table", "", "week-table"), head = make("thead"), days = make("tr"), hours = make("tr"), body = make("tbody");
    const cell = (text: string, scope?: string) => { const n = make(scope ? "th" : "td", text); if (scope) n.setAttribute("scope", scope); return n; };
    grid.append(make("caption", `${shown.label}, ${shown.unit}`), head, body); head.append(days, hours);
    const corner = cell("Place", "col"), end = cell(shown.end, "col"); corner.setAttribute("rowspan", "2"); end.setAttribute("rowspan", "2");
    days.append(corner);
    const firsts = new Set<number>(); let at = 0;
    for (const d of lib.weekDays(table.blocks)) { const n = cell(d.label, "colgroup"); n.setAttribute("colspan", String(d.span)); n.className = "week-day"; days.append(n); firsts.add(at); at += d.span; }
    days.append(end);
    table.blocks.forEach((b, i) => { const n = cell(lib!.blockHour(b), "col"); if (firsts.has(i)) n.className = "week-day"; hours.append(n); });
    for (const row of table.rows) {
      const line = make("tr"); line.append(cell(row.name, "row"));
      if (row.last < 0) {
        const n = cell("Not available right now"); n.className = "week-gap"; n.setAttribute("colspan", String(table.blocks.length + 1)); line.append(n); body.append(line); continue;
      }
      row.values.forEach((value, i) => {
        const n = cell(value === null ? "–" : shown.text(value)); n.dataset.level = String(lib!.shade(value, shown));
        if (firsts.has(i)) n.className = "week-day";
        if (value === null) n.setAttribute("aria-label", "not available");
        line.append(n);
      });
      const sum = cell(row.summary === null ? "–" : shown.text(row.summary)); sum.className = "week-end"; line.append(sum); body.append(line);
    }
    scroll.replaceChildren(grid);
    note.textContent = shown.note + (table.through ? ` Forecast through ${lib.weekTime(table.through)}. The first block has already started.` : "");
  }
  const when = (time: number) => new Date(time).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", hour: "numeric", minute: "2-digit" });
  const block = (title: string, lines: string[], href: string, link: string) => {
    const box = make("section"), list = make("ul"), a = make("a", link) as HTMLAnchorElement;
    a.href = href; a.target = "_blank"; a.rel = "noopener";
    list.append(...lines.map(l => make("li", l))); box.append(make("h3", title), list, a); return box;
  };
  /** Days 8 to 14 come from another source and load on their own, so they keep their box while the rest redraws. */
  const later = make("section");
  async function drawLater(signal: AbortSignal, outline: Promise<any>) {
    const two = await moduleAt("week-two"), outlook = await two.loadWeekTwo(signal, outline).catch(() => null);
    if (signal.aborted) return;
    const box = block("Hazards, days 8 to 14", two.weekTwoLines(outlook), two.WEEK_TWO_PAGE, "CPC hazards outlook");
    if (outlook?.posted) box.insertBefore(make("p", `Posted ${when(outlook.posted)}`, "week-note"), box.lastChild);
    later.replaceChildren(...box.childNodes);
  }
  function drawOutlooks(o: Awaited<ReturnType<Source["loadOutlooks"]>>) {
    const missing = "Not available right now.";
    const byDay = (rows: any[] | null, none: string) => !rows ? [missing] : rows.every(r => !r) ? [none]
      : rows.map((r, i) => r ? `${lib!.weekTime(r.start)} to ${lib!.weekTime(r.end)}: ${r.label}` : `Day ${i + 1}: no area marked in the county`);
    const pair = (name: string, rows: any[] | null) => rows ? [`${name} days (${rows[0].dates}): ${rows[0].text}. ${rows[1].text}.`] : [`${name} days: ${missing}`];
    outlooks.replaceChildren(
      block("Winter storm severity, next 3 days", byDay(o.winter, "No area marked in the county."), "https://www.wpc.ncep.noaa.gov/wwd/wssi/wssi.php", "Winter Storm Severity Index"),
      block("Chance of 4 inches of snow or more", byDay(o.snow, "No area marked in the county."), "https://www.wpc.ncep.noaa.gov/wwd/winter_wx.shtml", "WPC winter weather forecasts"),
      block("Hazards, days 3 to 7", !o.hazards ? [missing] : o.hazards.length ? o.hazards.map((h: any) => `${h.label}: ${h.dates}`) : ["No hazard area touches the county."], "https://www.wpc.ncep.noaa.gov/threats/threats.php", "WPC hazards outlook"),
      later,
      block("Wetter or drier than normal", [...pair("6 to 10", o.days6), ...pair("8 to 14", o.days8)], "https://www.cpc.ncep.noaa.gov/products/predictions/610day/", "CPC outlooks"),
    );
  }
  async function refresh() {
    clearTimeout(timer); request?.abort();
    const mine = request = new AbortController();
    if (!week) peak.textContent = "Loading the forecast…";
    try {
      lib ??= await moduleAt("week-ahead");
      if (mine.signal.aborted) return;
      if (!views.children.length) for (const v of lib.WEEK_VIEWS) {
        const item = document.createElement("calcite-segmented-control-item") as HTMLElement & { value: string; checked: boolean };
        item.value = v.id; item.checked = v.id === view; item.textContent = v.label; views.append(item);
      }
      const outline = Promise.race([county, new Promise((_, fail) => setTimeout(() => fail(Error("County outline not loaded")), 25000))]);
      // Handled here too, because the outlooks may be cancelled before they look at the outline.
      outline.catch(() => {});
      await Promise.all([
        lib.loadWeek(mine.signal).then(value => {
          if (mine.signal.aborted) return;
          week = value; checked = Date.now(); drawTable();
          const issued = value.filter(p => p.issued).map(p => p.issued as number);
          const link = make("a", "NWS Hanford's latest public briefing (PDF)") as HTMLAnchorElement; link.href = BRIEFING; link.target = "_blank"; link.rel = "noopener";
          source.replaceChildren(make("span", `${issued.length ? `Forecast issued ${when(Math.min(...issued))}, checked` : "Checked"} ${when(checked)}. `), link);
        }),
        // Caught here: this outlook failing must not stop the table.
        drawLater(mine.signal, outline).catch(() => {}),
        lib.loadOutlooks(mine.signal, outline).then(value => { if (!mine.signal.aborted) drawOutlooks(value); }),
      ]);
    } catch { if (!mine.signal.aborted && !week) peak.textContent = "The forecast could not be loaded. Close this and try again."; } finally {
      if (!mine.signal.aborted && dialog.open) timer = setTimeout(() => void refresh(), REFRESH);
    }
  }
  views.addEventListener("calciteSegmentedControlChange", () => { view = views.value; drawTable(); });
  dialog.addEventListener("calciteDialogClose", () => { clearTimeout(timer); request?.abort(); });
  return { open() { dialog.open = true; if (week) drawTable(); void refresh(); } };
}
