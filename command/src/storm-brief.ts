import type { ModuleLoader, Modules } from "./module-contracts.ts";

type Source = Modules["storm-ahead"];
const REFRESH = 15 * 60000;
const DISCUSSION = "https://forecast.weather.gov/product.php?site=HNX&issuedby=HNX&product=AFD";
const KEEP_WHOLE = 2 * 3600000;
const OUTLOOK = "https://www.wpc.ncep.noaa.gov/qpf/excessive_rainfall_outlook_ero.php";

/** WPC's flash flood outlook for the opening strip, and the forecaster's key messages one tap away. Each source fails on
 *  its own and says so. Rules for values and quoting live in site/lib/storm-ahead.js. */
export function createStormBrief({ moduleAt, county, host, changed, say, print }: { moduleAt: ModuleLoader; county: Promise<any>; host: HTMLElement; changed(): void; say(): void; print(): void }) {
  const make = (tag: string, value = "", className = "") => {
    const n = document.createElement(tag); n.textContent = value; if (className) n.className = className; return n;
  };
  const link = (text: string, href: string) => {
    const a = make("a", text) as HTMLAnchorElement; a.href = href; a.target = "_blank"; a.rel = "noopener"; return a;
  };
  const when = (time: number) => new Date(time).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
  const dialog = document.createElement("calcite-dialog") as HTMLElement & { open: boolean };
  dialog.id = "storm-brief"; dialog.setAttribute("modal", ""); dialog.setAttribute("heading", "Forecaster's key messages"); dialog.setAttribute("heading-level", "2");
  dialog.setAttribute("description", "NWS Hanford, in its own words. Covers its whole forecast area, not only Fresno County.");
  const words = make("section", "", "storm-words"), worst = make("section", "", "storm-words"), flood = make("section", "", "storm-words"), later = make("section", "", "storm-words");
  worst.hidden = true;
  // On a phone the headline has room for one button, so the county version and the printed map are offered here.
  const tell = document.createElement("calcite-button"); tell.textContent = "Say it"; tell.slot = "footer-end";
  tell.addEventListener("click", () => { dialog.open = false; say(); });
  const map = document.createElement("calcite-button"); map.textContent = "Print map"; map.slot = "footer-end"; map.setAttribute("appearance", "outline");
  map.addEventListener("click", () => { dialog.open = false; print(); });
  later.hidden = true;
  dialog.append(map, tell, words, worst, flood, later); host.append(dialog);

  let wholeAt = 0, lib: Source | null = null, outlook: Awaited<ReturnType<Source["loadFloodOutlook"]>> | null = null, timer: ReturnType<typeof setTimeout> | undefined;

  async function refresh() {
    clearTimeout(timer);
    try {
      lib ??= await moduleAt("storm-ahead");
      const outline = Promise.race([county, new Promise((_, fail) => setTimeout(() => fail(Error("County outline not loaded")), 25000))]);
      const next = await lib.loadFloodOutlook(AbortSignal.timeout(60000), outline);
      // A check that missed a day does not replace a whole one read within the last two hours: the day it missed may be the worst.
      if (!next.missing || !wholeAt || Date.now() - wholeAt > KEEP_WHOLE) { outlook = next; wholeAt = next.missing ? 0 : Date.now(); }
    } catch { if (!wholeAt || Date.now() - wholeAt > KEEP_WHOLE) { outlook = { days: [], missing: 5 }; wholeAt = 0; } }
    drawFlood(); changed();
    timer = setTimeout(() => void refresh(), REFRESH);
  }
  function drawFlood() {
    const list = make("ul"), { days, missing } = outlook!;
    list.append(...days.map(d => make("li", `${when(d.start)} to ${when(d.end)}: ${d.level}, ${d.chance}`)));
    if (missing) list.append(make("li", `${missing} of 5 days could not be checked.`));
    else if (days.length < 5) list.append(make("li", `No area marked in the county on the other ${5 - days.length === 1 ? "day" : `${5 - days.length} days`} of the next 5.`));
    flood.replaceChildren(make("h3", "Flash flood outlook, highest level in the county"), list,
      make("p", `Chance of rain heavy enough for flash flooding within 25 miles of a point. Not a warning.${days.length ? ` Issued ${when(Math.max(...days.map(d => d.issued)))}.` : ""}`, "week-note"),
      link("WPC Excessive Rainfall Outlook", OUTLOOK));
  }
  async function drawWords() {
    const more = link("Read the full forecast discussion", DISCUSSION);
    words.replaceChildren(make("p", "Loading the key messages…"), more);
    try {
      lib ??= await moduleAt("storm-ahead");
      const { messages, issued, newest } = await lib.loadKeyMessages(AbortSignal.timeout(60000));
      if (!messages.length) { words.replaceChildren(make("p", "No key messages in the last day's discussions."), more); return; }
      const list = make("ol"); list.append(...messages.map(m => make("li", m)));
      words.replaceChildren(make("p", `Issued ${when(issued!)}.${newest > issued! ? ` A newer discussion, ${when(newest)}, has no key messages.` : ""}`, "week-note"), list, more);
    } catch { words.replaceChildren(make("p", "The key messages could not be loaded."), more); }
  }
  /** What could come after this storm: CPC's risk areas for days 8 to 14. */
  async function drawLater() {
    try {
      const two = await moduleAt("week-two"), outlook = await two.loadWeekTwo(AbortSignal.timeout(60000), county).catch(() => null), list = make("ul");
      list.append(...two.weekTwoLines(outlook).map(line => make("li", line)));
      later.replaceChildren(make("h3", "Next: days 8 to 14"), list,
        make("p", `Highest risk level that touches the county. An early signal, not a warning.${outlook?.posted ? ` Posted ${when(outlook.posted)}.` : ""}`, "week-note"),
        link("CPC Hazards Outlook", two.WEEK_TWO_PAGE));
      later.hidden = false;
    } catch { /* The page itself could not load the reader; the rest of the dialog stands. */ }
  }
  return {
    refresh,
    get outlook() { return outlook; },
    /** The sentence behind the headline's place and hours. */
    peak(detail: string) { worst.hidden = !detail; worst.replaceChildren(make("h3", "Where and when it is heaviest"), make("p", detail)); },
    open() { dialog.open = true; void drawWords(); void drawLater(); },
  };
}
