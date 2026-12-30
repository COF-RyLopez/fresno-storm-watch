import type { Concern, FeedState } from "./contracts";
import type { Modules, ModuleLoader } from "./module-contracts";
import type { Picture } from "./city-pdf";
import type { WatchArea } from "../../site/lib/watch-areas.js";

const el = (tag: string, text?: string, className?: string) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (className) n.className = className;
  return n;
};
const FRESH = 30 * 60000, RETRY = 5 * 60000;
export interface CityRow { label: string; value: string; note?: string | null; hot?: boolean; open?: string; url?: string }

/** One city's panel: what is heading its way, what the city posted, and a briefing to copy. Rules are in site/lib/city-model.js.
 *  The forecast loads when a city is opened, not for all fifteen on every visit. */
export function createCityPanel({ tools, moduleAt, feeds, watching, backdrop, select, notify, changed }: {
  tools: Modules["city-model"]; moduleAt: ModuleLoader; feeds: () => FeedState;
  /** Areas to watch and the contact list, for the lines of the status PDF that name them. */
  watching: () => { areas: WatchArea[]; contacts: any };
  /** The county line and rivers under the pictures. */
  backdrop: (signal: AbortSignal) => Promise<{ county: any; rivers: any }>; select: (id: string) => void;
  notify: (text: string) => void; changed: (id: string) => void;
}) {
  const forecasts = new Map<string, { at: number; place: any; loading: boolean }>();
  const outlookOf = (id: string) => feeds().cities?.cities.find((o: any) => o.city.id === id);
  const read = (outlook: any, place: any) => {
    const ends = outlook.covers.map((a: any) => a.alertTiming?.end).filter(Number.isFinite);
    return tools.cityWeather(place, ends.length ? Math.max(...ends) : null);
  };
  function weatherFor(outlook: any) {
    const { city } = outlook, held = forecasts.get(city.id), age = held ? Date.now() - held.at : Infinity;
    if (!held?.loading && age > (held?.place ? FRESH : RETRY)) {
      const entry = { at: Date.now(), place: held?.place ?? null, loading: true };
      forecasts.set(city.id, entry);
      void tools.loadCityWeather(city, AbortSignal.timeout(20000)).then(place => { entry.place = place; }, () => { entry.place = null; })
        .finally(() => { entry.loading = false; changed(city.id); });
    }
    const now = forecasts.get(city.id)!;
    if (!now.place) return now.loading ? undefined : null;
    return read(outlook, now.place);
  }
  /** The forecast for a PDF: the held one while fresh, else a new one. Null is printed as "Not available". */
  async function forecastFor(outlook: any) {
    const held = forecasts.get(outlook.city.id);
    if (held?.place && Date.now() - held.at <= FRESH) return read(outlook, held.place);
    try {
      const place = await tools.loadCityWeather(outlook.city, AbortSignal.timeout(20000));
      forecasts.set(outlook.city.id, { at: Date.now(), place, loading: false });
      return read(outlook, place);
    } catch { return null; }
  }
  /** The pictures each page carries: rain over the county, the city's rain by six hours, and its creek if that is past a published stage. */
  async function pictures(outlooks: any[], forecast: any[]): Promise<Picture[][]> {
    // The rain map gets a limited wait: a page without it still says so, and the numbers are in the text.
    const signal = AbortSignal.timeout(25000), [draw, under] = await Promise.all([moduleAt("report-picture"), backdrop(signal)]);
    const { rain } = await draw.loadReportWeather(signal);
    return outlooks.map((outlook, i) => {
      const { city } = outlook, over = outlook.over[0], shape = feeds().mapContext?.cities?.features.find((f: any) => f.properties.id === city.id)?.geometry ?? null;
      const readings = over && feeds().bundle?.input?.entries?.find((e: any) => e.id === over.id)?.gauge, display = over && feeds().features.find((f: any) => f.properties?.gaugeId === over.id)?.properties?.gaugeDisplay;
      const level = draw.levelSeries(readings, display), gap = 12, widths = level ? [166, 171, 171] : [196, 324], height = 126, size = 7.5;
      const panels: ((ctx: CanvasRenderingContext2D, width: number) => string)[] = [
        (ctx, width) => draw.drawWeatherMap(ctx, { width, height, size, kind: "rain", layer: rain, county: under.county, rivers: under.rivers, outline: shape, point: city.at, name: city.name }),
        ...(level ? [(ctx: CanvasRenderingContext2D, width: number) => draw.drawLevel(ctx, { width, height, size, title: over.name, ...level })] : []),
        (ctx, width) => draw.drawBars(ctx, { width, height, size, title: `Rain in ${city.name}, every six hours`, note: "NWS forecast, inches", blocks: forecast[i]?.blocks ?? null, format: draw.inchText, least: .5 }),
      ];
      let x = 0;
      return panels.map((panel, k) => {
        const canvas = document.createElement("canvas"), width = widths[k]!, left = x;
        x += width + gap; canvas.width = width * 3; canvas.height = height * 3;
        const ctx = canvas.getContext("2d")!;
        ctx.scale(3, 3);
        panel(ctx, width);
        return { x: left, width, height, jpeg: canvas.toDataURL("image/jpeg", .88) };
      });
    });
  }
  let making = false;
  async function makePdf(ids: string[], name: string) {
    if (making) return;
    if (feeds().loading) { notify("Command is still checking its sources. Try again in a moment."); return; }
    making = true; notify(ids.length === 1 ? `Making the PDF for ${name}…` : `Making ${ids.length} pages…`);
    try {
      // The writer is large, so it loads only when someone asks for a PDF.
      const [sheets, { cityPdf }] = await Promise.all([moduleAt("city-sheet"), import("./city-pdf")]);
      const rain = await sheets.loadMeasuredRain(AbortSignal.timeout(20000)).catch(() => null);
      const outlooks = ids.map(outlookOf).filter(Boolean), forecast = await Promise.all(outlooks.map(forecastFor));
      const drawn = await pictures(outlooks, forecast).catch(() => null);
      const now = Date.now(), { areas, contacts } = watching();
      const file = new Blob([await cityPdf(outlooks.map((outlook, i) => sheets.citySheet({ outlook, weather: forecast[i], feeds: feeds(), rain, areas,
        office: contacts?.agencies.county ?? null, href: location.href }, now)), drawn) as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
      const a = el("a") as HTMLAnchorElement, url = URL.createObjectURL(file);
      a.href = url; a.download = sheets.sheetFile(name, now); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      notify(`${ids.length === 1 ? `PDF for ${name}` : `PDF with ${ids.length} pages`} saved to your downloads. Check it, then email it.`);
    } catch { notify("The PDF could not be made. Try again in a moment."); }
    finally { making = false; }
  }
  return {
    /** One city's status PDF, or every city's in one file. */
    pdfButton(ids: string[], name: string) {
      const b = el("button", ids.length === 1 ? "Make status PDF for " + name : `Make status PDF for all ${ids.length} cities`, "city-copy") as HTMLButtonElement;
      b.type = "button"; b.onclick = () => void makePdf(ids, name);
      return b;
    },
    /** Key facts, or null for anything that is not a city. */
    glance(c: Concern): { title: string; headline: null; rows: CityRow[] } | null {
      const outlook = c.kind === "city" && outlookOf(c.id);
      if (!outlook) return null;
      return { title: c.name, headline: null, rows: [
        ...tools.cityRows(outlook, weatherFor(outlook)),
        ...tools.citySandbagRow(outlook.city, feeds().reference),
        ...tools.cityPostRows(outlook.city, feeds().cityPosts),
      ] };
    },
    copyButton(c: Concern) {
      const b = el("button", "Copy briefing for " + c.name, "primary city-copy") as HTMLButtonElement;
      b.type = "button";
      b.onclick = async () => {
        const outlook = outlookOf(c.id);
        if (!outlook) return;
        const weather = weatherFor(outlook);
        if (weather === undefined) { notify("The forecast is still loading. Try again in a moment."); return; }
        try { await navigator.clipboard.writeText(tools.cityBriefing(outlook, weather)); notify(`Briefing for ${c.name} copied. Paste it into an email or text.`); }
        catch { notify("This browser blocked copying. Open “Read the briefing” and copy it there."); }
      };
      return b;
    },
    briefing(c: Concern) {
      const outlook = outlookOf(c.id), weather = weatherFor(outlook);
      return [el("p", weather === undefined ? "The forecast is still loading." : tools.cityBriefing(outlook, weather), "city-briefing")];
    },
    /** Facebook's own box loads only once the reader opens the section: opening it contacts Facebook. */
    facebook(c: Concern, fold: () => HTMLDetailsElement | null): Node[] {
      const city = outlookOf(c.id).city, page = tools.facebookPage(city), src = tools.facebookEmbed(city);
      if (!page) return [];
      const open = el("a", "Open on Facebook") as HTMLAnchorElement;
      open.href = page; open.target = "_blank"; open.rel = "noopener";
      if (!src) return [el("p", `Facebook does not show ${city.facebookName ?? "this city’s"}${city.facebookName ? "’s" : ""} posts outside Facebook.`), open];
      const holder = el("div", undefined, "city-facebook");
      const load = () => {
        if (holder.childElementCount) return;
        const frame = document.createElement("iframe");
        frame.src = src; frame.title = `${city.name} posts on Facebook`; frame.loading = "lazy"; frame.referrerPolicy = "no-referrer";
        frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
        holder.append(frame);
      };
      queueMicrotask(() => { const d = fold(); if (!d) return; if (d.open) load(); d.addEventListener("toggle", () => { if (d.open) load(); }); });
      return [holder, el("p", "Shown by Facebook. If the box is empty, open the page.", "when"), open];
    },
    sources(c: Concern) {
      const { city } = outlookOf(c.id), site = el("a", city.name + " website") as HTMLAnchorElement;
      site.href = city.site; site.target = "_blank"; site.rel = "noopener";
      return [site,
        el("p", "Rain and gusts are the National Weather Service forecast at the city center. Creek levels are at the nearest forecast point, not in the city."),
        el("p", "City posts are titles from the city’s own website, checked about every 30 minutes. An empty alert page does not mean the city has no problems.")];
    },
    /** The fifteen cities as buttons, affected ones first. */
    list(ids: string[], quiet = false) {
      const known = new Map(feeds().reference.map(r => [r.id, r])), box = el("div", undefined, "city-list");
      for (const id of ids) {
        const r = known.get(id);
        if (!r) continue;
        const b = el("button") as HTMLButtonElement;
        b.type = "button"; b.onclick = () => select(id);
        // A quiet city is only its name; the line above the list already says why.
        b.append(el("strong", r.name), ...(r.affected || !quiet ? [el("span", r.change)] : []));
        box.append(b);
      }
      return box;
    },
    /** For an alert: which cities it covers. Null when it covers none. */
    affected(c: Concern): { title: string; ids: string[] } | null {
      const outlook = feeds().cities;
      if (!outlook || c.kind !== "alert") return null;
      const cities = tools.citiesFor(c, outlook);
      if (!cities.length) return null;
      return { title: cities.length === outlook.cities.length ? "All 15 cities are in this alert" : `Cities affected: ${cities.map((x: any) => x.name).join(", ")}`, ids: cities.map((x: any) => x.id) };
    },
  };
}
