import "./style.css";
import type { Concern, FeedState } from "./contracts";
import type { Bounds, Camera, Modules, TerrainMap } from "./module-contracts";
import type { Change } from "../../site/lib/forecast-changes.js";
import type { WatchArea, WhoToCall } from "../../site/lib/watch-areas.js";
import { createModuleLoader } from "./module-loader";
import { createCommandWeather, COMPACT_VIEW_QUERY, type WeatherMode } from "./weather-controller";
import { createWeatherAnswers, type Answer } from "./weather-answers";
import { createWeekAhead } from "./week-ahead";
import { createStormBrief } from "./storm-brief";
import { createAgencyReports, type ReportAgency, type Seeing } from "./agency-reports";
import { createDayCards } from "./day-cards";
import { createCommandInspector } from "./inspector";
import { createCommandLayout } from "./layout";
import { createPhoneLayout } from "./phone-layout";
import { releaseTrendSection } from "./release-trend";
import { createCameraPanel } from "./camera-panel.ts";
import { createCityPanel, type CityRow } from "./city-panel";
import { startClock } from "./clock";
import { createCommandStatus } from "./status";
import { alertSwatch, changeWords, createFocusView } from "./focus-view";
import { createSayIt } from "./say-it";
import { createPublicMap } from "./public-map";
import { createReportView } from "./report-view";
import { createStateRoadView } from "./state-road-view";
import { litCircle, litShape } from "./spotlight-shape";
import { createCommandFocus, bindFocusInput } from "./focus";
import { chooseGround, chooseRenderer, fallbackNote, groundSwitchHref, groundSwitchLabel, switchHref, switchLabel, MODULE, type RendererId, type RendererReason } from "./renderer";

// Existing verified collectors stay separate from this build and its rendering engine.
const root = new URL("../", document.baseURI);
const moduleAt = createModuleLoader(root);
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const el = (tag: string, text?: string, className?: string) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (className) n.className = className;
  return n;
};
const button = (text: string, action: () => void, cls?: string) => {
  const b = el("button", text, cls) as HTMLButtonElement;
  b.type = "button";
  b.onclick = action;
  return b;
};
const date = (value: any) => {
  const n = typeof value === "string" ? Date.parse(value) : value;
  return Number.isFinite(n)
    ? new Date(n).toLocaleString("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      })
    : "Time not supplied";
};
const link = (text: string, href: string) => {
  const a = el("a", text) as HTMLAnchorElement;
  try {
    const u = new URL(href, location.href);
    if (!["https:", "http:"].includes(u.protocol)) return el("span", text);
    a.href = u.href;
    a.target = "_blank";
    a.rel = "noopener";
  } catch {
    return el("span", text);
  }
  return a;
};
const [model, data, privateModel, privateUI, config, eoc] = await Promise.all([
  moduleAt("command-model"),
  moduleAt("command-data"),
  moduleAt("command-private"),
  moduleAt("command-private-ui"),
  import(/* @vite-ignore */ new URL("config.js", root).href),
  import(/* @vite-ignore */ new URL("eoc-config.js", root).href),
]);
const { current: currentRecord } = await moduleAt("eoc-model");
const alertList = await moduleAt("alert-list");
const cityTools = await moduleAt("city-model");
const stormTools = await moduleAt("storm-ahead");
const stormPeaks = await moduleAt("storm-peak");
const state = model.createCommandState();
const { createForecastPlayback } = await moduleAt("command-weather-player");
const cameras = new Map<string, any>();
let feeds: FeedState = {
  concerns: [],
  reference: [],
  features: [],
  errors: {},
  checked: {},
  loading: true,
};
// Set once the first check of every source has finished (renderList); one pending feed redraw (collector onChange).
let firstCheckDone = false, feedFrame = 0;
let map: TerrainMap | undefined,
  mapLoading: Promise<void> | undefined,
  privateView: any,
  auth: any,
  authLoading: Promise<void> | undefined;
let showAll = false,
  lastEvidence = "";
const focus = createCommandFocus(model.concernFocusBounds);
// Off until asked for (Map key, or Burn scars in the list): the map opens with the storm and the gauges only.
let burnContextPreference = false;
// FEMA flood zones: off by default, loaded once on first use (thousands of polygons), drawn as map context only.
let floodZonePreference = false,
  floodZones: any = null,
  floodZoneError = "",
  floodZoneLoading: Promise<void> | undefined;
// Satellite-observed water: off by default. "" is the latest pass pair; otherwise the file of a 2023 replay date.
const satelliteTools = moduleAt("satellite-water");
let satellitePreference = false,
  satelliteChoice = "",
  satelliteDays: any[] = [],
  satelliteWater: any = null,
  satelliteNote = "",
  satelliteRequest = 0;
// Mill Creek flood areas: a trial model result, off by default. null draws every modeled flow in its own color.
const millCreekTools = moduleAt("mill-creek-flood-areas");
let millCreekPreference = false,
  millCreekSize: number | null = null,
  millCreekAreas: any = null,
  millCreekPicture: any = null,
  millCreekError = "",
  millCreekLoading: Promise<void> | undefined;
let powerNetworkPreference = false,
  powerNetwork: any = null,
  powerNetworkError = "",
  powerNetworkLoading: Promise<void> | undefined,
  powerLines: any = null, powerLinesVersion = 0, powerLinesFor: [any, string | null] | null = null;
// Pump readiness checks (owner backup confirmations and follow-up assignments) can be turned off per browser,
// for a county that does not run that workflow. On by default; power, rainfall and drainage traces are unaffected.
const PUMP_READINESS_KEY = "frog-pump-readiness";
let pumpReadinessEnabled = true;
try { pumpReadinessEnabled = localStorage.getItem(PUMP_READINESS_KEY) !== "off"; } catch { /* Storage can be disabled; stays on. */ }
const referenceTools = moduleAt("command-reference");
const cardTools = await moduleAt("focus-card");
/** The place in the link that opened the page. */
const arrivedAt = model.routeState(location.hash).selected;
let referenceMatches: any[] = [],
  referenceResults = new Map<string, Concern>(),
  searchGeneration = 0,
  searchLoading = false;
const referenceSearch = (
  await moduleAt("command-search")
).createCommandSearch();
let advisoryRoadRequest: AbortController | undefined;
let advisoryRoadContext: {
  id:string; revision?:string; status:string; features:any[];
  matched:string[]; unmatched:string[]; failed:string[]; limited:boolean;
} | undefined;
let privateSelection: Concern | undefined;
let refreshFeeds: () => void = () => {};
let authorizedSites: Concern[] = [], inventoryChecked: number | null = null;
/** Traced FMFCD candidates per authorized pump; cleared when the inventory reloads (new record ids). */
let pumpReadinessState: any = null, drainageRain: any = null, drainageRainError = "", drainageRainTimer: ReturnType<typeof setTimeout> | undefined,
  drainageReview: Concern | null = null, readinessController: any = null, authSession: any = null,
  repaintReadiness: (() => void) | null = null;
const drainageTraces = new Map<string, { record: any; result: any; radius: number; start: string | null; base: any[] }>();
let privateScope = "";
let privateCamera = false;
/** Where to return to while the wide weather view is open, and whether the camera has got out there yet. */
let wideReturn: Camera | null = null, wideReached = false;
/** One alert at a time: the alert or area that has the map to itself, or null. docs/command-weather-layout.md */
let focusId: string | null = null, focusName = "", focusDetails = false;
/** Its forecast was asked for from its card, and is on the map now. `weatherBefore` is what the county map showed until then. */
let focusWeather = false, forecastOn = false, weatherBefore: { mode: WeatherMode; at: number | null } | null = null;
let weatherAt: number | null = null, openingAt: number | null = null, weatherOpened = false;
/** Set just below, once the weather row it arranges exists. */
let phone: ReturnType<typeof createPhoneLayout> | undefined;
const layout = createCommandLayout({resize:()=>{placeFocus();requestAnimationFrame(()=>map?.resize());},onPane:value=>pane(value)});
const status = createCommandStatus({resize:()=>requestAnimationFrame(()=>map?.resize())});
$("attention-toggle").onclick=()=>layout.toggleAttention();
// The tools can finish loading after the first layout and put back their own direction, so set it again once they are ready.
void customElements.whenDefined("calcite-action-bar").then(() => ($("map-action-bar") as any).componentOnReady?.()).then(() => layout.refresh());
/** Set once the week exists; the inspector draws itself before that. */
let openDay: { close(): void; dismiss(): void } | undefined;
const inspector = createCommandInspector({pane,resize:()=>map?.resize(),changed:panel=>{
  layout.inspector(panel!==null);
  // On a phone an open day sits under the map and has its own way back.
  if (matchMedia(COMPACT_VIEW_QUERY).matches || panel === "day" || panel === "reading") return;
  if (panel === null) openDay?.close(); else openDay?.dismiss();
}});
/** Fresno County's outline, shared with the radar reading so a phone downloads it once. */
let countyLoaded: (shape: any) => void = () => {};
const county = new Promise<any>(resolve => { countyLoaded = resolve; });
/** The person opened a weather question, so a selected alert is drawn as an outline under it. */
let weatherAsked = false;
/** The person chose something, so the opening rain map no longer opens by itself. */
let touched = false;
const openWeather = (mode: WeatherMode, options: { at?: number; autoplay?: boolean } = {}) => { touched = weatherOpened = true; void weather.select(mode, options); };
const weekAhead = createWeekAhead({ moduleAt, county, host: document.body });
const stormBrief = createStormBrief({ moduleAt, county, host: document.body, changed: () => { if (feeds) renderCoverage(); }, say: () => sayCounty(), print: () => printMap() });
const dayCards = createDayCards({
  moduleAt, host: $("day-cards"), note: $("day-more"), view: $("day-view"), select: id => select(id),
  context: () => ({ alerts: feeds?.concerns.filter(c => c.kind === "alert") ?? [], alertsChecked: !!feeds?.checked["NWS alerts"] && !feeds.errors["NWS alerts"], outlook: stormBrief.outlook, storm: stormTools.stormAhead(feeds?.concerns ?? []) }),
  loaded: () => { if (feeds) renderCoverage(); },
  show: (mode, at) => openWeather(mode, { at }),
  seek: (mode, at) => { if (!weather.seek(mode, at)) openWeather(mode, { at }); },
  clear: () => openWeather("off"),
  // The storm is the first thing on the map: the heaviest six hours it can show, held still.
  ready: at => { openingAt = at; if (at !== null && !touched && !current() && state.value.view === "watch") openWeather("rain", { at }); },
  compact: () => matchMedia(COMPACT_VIEW_QUERY).matches, backLabel: () => phone?.on ? "‹ Map" : "‹ All days",
  toMap: () => { if (state.value.mobile !== "map") pane("map"); },
  panel: open => { if (!open || !matchMedia(COMPACT_VIEW_QUERY).matches) inspector.day(open); },
});
openDay = dayCards;
window.addEventListener("popstate", e => dayCards.returned(e.state));
/** An open day sits under the map on a phone and has the side panel elsewhere, also after the window changes size. */
function placeDayView() {
  const view = $("day-view"), dock = $("forecast-dock"), side = $("day-inspector");
  if (!matchMedia(COMPACT_VIEW_QUERY).matches) {
    if (view.parentElement !== side) { side.append(view); if (!view.hidden) inspector.day(true); }
  } else if (view.nextElementSibling !== dock) { dock.before(view); inspector.day(false); }
}
placeDayView();
const weatherAnswers = createWeatherAnswers({
  moduleAt, county, host: $("weather-answers"), layerViews: $("layer-views"), line: $<HTMLButtonElement>("phone-answer"),
  open: (mode, options) => {
    // On a phone the answer is on the map, so go there; the layer starts once the map is visible.
    if (matchMedia(COMPACT_VIEW_QUERY).matches && state.value.mobile !== "map") pane("map");
    openWeather(mode, options);
  },
  close: () => openWeather("off"), openWeek: () => weekAhead.open(),
});
phone = createPhoneLayout({
  changed: on => { weatherAnswers.phone(on); layout.refresh(); },
  resized: () => keepHome(),
  find: openAttention,
  week: () => weekAhead.open(), key: () => inspector.show("key"), wide: () => setWide(true), fit: () => fitMap(),
});
phone.place();
$("attention-map").onclick = () => pane("map");
$("weather-close").onclick = () => { if (focusWeather) hideForecast(); else openWeather("off"); };
const creekRecords = () => ({ concerns: feeds?.reference ?? [], gauges: feeds?.features.filter((f: any) => f.properties?.gaugeDisplay) ?? [] });
/** The Creeks button's answer follows the river records, whether or not its layer is open. */
async function answerCreeks() {
  try {
    const source = await moduleAt("creek-map"), { concerns, gauges } = creekRecords(), creeks = source.creekList(concerns, gauges);
    if (creeks.length) weatherAnswers.creeks(source.creekAnswer(creeks) as Answer);
  } catch { /* The button still opens the layer. */ }
}
const riverRecords = () => ({ reservoirs: feeds?.bundle?.input?.reservoirs ?? null, settings: feeds?.bundle?.input?.reservoirSettings ?? null, gauges: creekRecords().gauges });
/** Set once loaded, so Details can draw without waiting for it. */
let riverTools: Awaited<ReturnType<typeof loadRiverTools>> | undefined;
const loadRiverTools = () => moduleAt("river-map");
/** The Rivers button's answer, as for Creeks. The first load also redraws a river already open in Details. */
async function answerRivers() {
  try {
    const first = !riverTools;
    riverTools ??= await loadRiverTools();
    const list = riverTools.riverList(riverRecords());
    if (list.lakes.length || list.rivers.length) weatherAnswers.rivers(riverTools.riverAnswer(list) as Answer);
    if (first) renderEvidence();
  } catch { /* The button still opens the layer. */ }
}
/** Areas past a published limit, and who to bring in. They show up by themselves in the list, on the map and in Details, and go the
 *  same way: docs/watch-areas.md. */
let areaTools: Modules["watch-areas"] | undefined, scarTools: Modules["burn-scar-watch"] | undefined, areaContacts: any = null, areaShapes: any = null, areaShapesAsked = false, areaContactsFailed = false;
let areas: WatchArea[] = [];
async function loadAreaTools() {
  [areaTools, scarTools, changeTools] = await Promise.all([moduleAt("watch-areas"), moduleAt("burn-scar-watch"), moduleAt("forecast-changes")]);
  try { areaContacts = await areaTools.loadWaterContacts(AbortSignal.timeout(25000)); areaContactsFailed = false; }
  catch { areaContactsFailed = true; } // the areas still show, and the panel says the list is missing
  // Before the first river records there is nothing to draw, and the rest of the page may not be ready.
  if (feeds.bundle) { refreshAreas(); refreshChanges(); renderList(); renderCoverage(); renderEvidence(); updateMap(); }
}
/** What got worse since this device last opened each place: the bar in the headline, the marks on the map and the old and new numbers on
 *  the card. Kept on this device only. docs/forecast-changes.md */
const SEEN_KEY = "command-forecasts-seen";
let changeTools: Modules["forecast-changes"] | undefined, changes: Change[] = [], seenPlaces: Record<string, any> = {};
/** The change shown on the open place, kept there after its mark is gone; and the place already noted as seen. */
let openedChange: { id: string; change: Change } | null = null, notedPlace: string | null = null;
try { const saved = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}"); if (saved && typeof saved === "object") seenPlaces = saved; } catch { /* Compared with yesterday, as on a new device. */ }
const riverEntries = () => feeds?.bundle?.input?.entries ?? [];
const changeInputs = () => ({ gauges: creekRecords().gauges.filter((g: any) => String(g.properties.id).startsWith("river:")), entries: riverEntries(),
  alerts: feeds.concerns.filter(c => c.kind === "alert"), areas, burnRain: feeds.burnRain, history: feeds.forecastHistory ?? null, seen: seenPlaces });
/** Before the recent forecasts arrive, nothing is called new and nothing is noted as seen. */
const changesReady = () => !!changeTools && (!!feeds.checked["Recent forecasts"] || !!feeds.errors["Recent forecasts"]);
const changeAt = (id: string) => changes.find(c => c.id === id || c.ids?.includes(id));
function refreshChanges() { changes = changesReady() ? changeTools!.forecastChanges(changeInputs()) : []; }
/** Opening a place settles it: it is quiet until something new happens there. */
function noteSeen(id: string) {
  if (!changesReady()) return;
  const change = changeAt(id);
  if (change) openedChange = { id, change };
  else if (notedPlace === id) return;
  notedPlace = id;
  seenPlaces = changeTools!.remember(seenPlaces, changeTools!.seenNow(id, changeInputs()));
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(seenPlaces)); } catch { /* Applies to this page only. */ }
  refreshChanges(); renderCoverage();
}
function openChange(change: Change) {
  if (change.id) { select(change.id); return; }
  noteSeen("rain"); notedPlace = null; openedChange = null;
  openWeather("rain", {});
}
function changeBar() {
  const bar = button("", () => { if (changes[0]) openChange(changes[0]); }, "change-bar"), words = el("span");
  words.append(el("b", changes[0].line), el("small", changeTools!.changesSince(changes)));
  bar.append(words);
  return bar;
}
function refreshAreas() {
  if (!areaTools || !scarTools || !feeds.bundle) { areas = []; return; }
  const { reservoirs, settings } = riverRecords(), { gauges } = creekRecords();
  const held = changeTools?.heldCreeks({ gauges, entries: riverEntries(), history: feeds.forecastHistory ?? null });
  areas = areaTools.watchAreas({ gauges, reservoirs, settings, contacts: areaContacts, held });
  if (feeds.burnRain) areas = areaTools.orderAreas([...areas, ...scarTools.burnScarAreas({ ...feeds.burnRain, context: feeds.mapContext, contacts: areaContacts,
    alerts: feeds.concerns.filter(c => c.kind === "alert") })]);
  // Watershed outlines are fetched the first time a creek needs one.
  if (areaShapesAsked || !areas.some(a => typeof a.outline === "string")) return;
  areaShapesAsked = true;
  void moduleAt("creek-map").then(source => source.loadCreekShapes(AbortSignal.timeout(25000)))
    .then(shapes => { areaShapes = shapes; updateMap(); renderEvidence(); }, () => { areaShapesAsked = false; updateMap(); });
}
/** Flood alerts for one agency's report: over the area, the place that agency looks after, or, for a city, any part of the city. The alerts are the
 *  ones on screen when the report was opened. */
function reportAlerts(area: WatchArea) {
  const alerts = feeds.concerns;
  return (to: ReportAgency, now: number) => areaTools!.alertsFor(alerts, [{ name: area.name, at: area.point, shape: areaTools!.areaShape(area, areaShapes) },
    ...(to.spot ? [{ name: to.spot.name, at: to.spot.at }] : []),
    ...(to.city ? [{ name: to.short, shape: feeds.mapContext?.cities?.features.find((f: any) => f.properties.id === to.city)?.geometry ?? null }] : [])], now);
}
const agencyReports = createAgencyReports({ moduleAt, host: document.body, notify });
/** What one agency's report needs beyond the area's own words: the weather, and the forecast at the place it looks after. A source that
 *  fails leaves its panel saying so. The readings are the ones on screen when the report was opened, so its words and pictures agree. */
function reportSeeing(area: WatchArea, now: number) {
  const seen = feeds, rains = new Map<string, Promise<any>>();
  return async (to: ReportAgency, signal: AbortSignal): Promise<Seeing> => {
    const [draw, words, rivers, creeks] = await Promise.all([moduleAt("report-picture"), moduleAt("agency-report"), loadRiverTools(), moduleAt("creek-map")]), failed = () => null;
    const at = to.spot?.at ?? area.point, place = at.join(), key = to.spot?.gauge ?? area.key;
    const own = draw.levelSeries(seen.bundle?.input?.entries?.find((e: any) => e.id === key)?.gauge, seen.features.find((f: any) => f.properties?.gaugeId === key)?.properties?.gaugeDisplay);
    const title = key === area.key ? area.name : seen.bundle?.input?.gauges?.stations?.find((s: any) => s.id === key)?.name ?? key;
    // Two agencies can share a place, so moving from one to the other must not cancel its rain.
    if (!rains.has(place)) rains.set(place, draw.loadSpotRain(at, AbortSignal.timeout(45000), now).catch(() => { rains.delete(place); return null; }));
    const [weather, rain, lines, shapes, outline] = await Promise.all([draw.loadReportWeather(signal), rains.get(place)!,
      rivers.loadRiverLines(signal).catch(failed), areaShapes ?? (typeof area.outline === "string" ? creeks.loadCreekShapes(signal).catch(failed) : null), county]);
    const land = areaTools!.areaLayer([area], shapes).outlines[0]?.geometry ?? null;
    return { lines: words.spotLines({ spot: to.spot, area, title, level: own, rain }, now), level: own, title,
      strip: ({ pictureStrip }) => pictureStrip([
        [own ? 166 : 196, (ctx, width, height, size) => draw.drawWeatherMap(ctx, { width, height, size, kind: "rain", layer: weather.rain, county: outline, rivers: lines, outline: land, point: area.point, name: area.name })],
        ...(own ? [[171, (ctx: CanvasRenderingContext2D, width: number, height: number, size: number) => draw.drawLevel(ctx, { width, height, size, title, ...own }, now)] as [number, any]] : []),
        [own ? 171 : 324, (ctx, width, height, size) => draw.drawBars(ctx, { width, height, size, title: `Rain at ${to.spot?.name ?? area.name}, six hours each`, note: "NWS forecast, inches of water", blocks: rain?.blocks ?? null, format: draw.inchText, least: .5 })],
      ]),
      picture: (asks: string[], by: string) => draw.agencyPicture({ area, to, asks, by, spot: to.spot, weather, rain, county: outline, rivers: lines,
        outline: land, level: own, levelTitle: title, hours: draw.scarHours(seen.burnRain?.forecast, area.key, now) }, now) };
  };
}
const sayDialog = createSayIt({ moduleAt, host: document.body, notify });
const alertsUnread = () => !feeds.checked["NWS alerts"] || !!feeds.errors["NWS alerts"];
/** The map the EOC prints for the press, from the alerts as they are now. */
const publicMap = createPublicMap({ moduleAt, host: document.body, root, notify, live: () => ({ concerns: feeds.concerns, alertsMissing: alertsUnread() }) });
const printMap = () => void publicMap.open();
/** The open alert or area, in words for someone who cannot see the map. */
function sayPlace() {
  const c = current(), area = c && areaFor(c);
  if (c) void sayDialog.open({ name: area?.name ?? c.name, contacts: areaContacts, area: area ?? null, form: "phone", alertsMissing: alertsUnread(),
    facts: (lib, now) => lib.withPeople(area ? lib.areaFacts(area) : lib.alertFacts(c, now), affectedBy(c)), ask: lib => area ? "" : lib.alertAsk(c) });
}
const reportView = createReportView({ moduleAt, feeds: () => feeds, select: id => select(id), changed: () => { renderList(); renderEvidence(); updateMap(); },
  ask: c => void sayDialog.open({ name: c.name, contacts: areaContacts, area: null, form: "phone", alertsMissing: false, facts: () => c.report!.say, ask: () => c.report!.sayAsk }) });
const stateRoadView = createStateRoadView({ moduleAt, feeds: () => feeds, select: id => select(id), changed: () => renderList() });
/** The whole county, from the same lines the headline shows. */
let countyLines = { peak: "", flood: "", until: "" };
async function sayCounty() {
  peopleTools ??= await moduleAt("who-affected").catch(() => null);
  void sayDialog.open({ name: "Fresno County", contacts: areaContacts, area: null, form: "briefing", alertsMissing: alertsUnread(), ask: () => "",
    facts: (lib, now) => lib.countyFacts({ alerts: feeds.concerns, areas, risk: scarTools?.officialRisk(feeds.burnRain?.briefing) ?? null, ...countyLines, alertsMissing: alertsUnread(), power: peopleTools?.countyPower(feeds) ?? "",
      unread: [...(stormBrief.outlook ? [] : ["flash flood risk"]), ...(feeds.burnRain?.forecast ? [] : ["burn scars"]), ...(feeds.bundle ? [] : ["creeks and lakes"])] }, now) });
}
/** Reports are for agencies outside the EOC: nothing to write when only the County is named. */
function reportButton(area: WatchArea) {
  if (!areaContacts || !area.who.cities.length && area.who.bringIn.every(b => b.name === areaContacts.agencies.county.name)) return [];
  return [button("Write agency reports", () => void agencyReports.open({ area, contacts: areaContacts, alertsFor: reportAlerts(area),
    alertsMissing: !feeds.checked["NWS alerts"] || !!feeds.errors["NWS alerts"], seeing: now => reportSeeing(area, now) }), "primary city-copy")];
}
let peopleTools: Modules["who-affected"] | null = null, homes: any, peopleAsked = false, peopleKept: { key: string; count: number } | null = null;
/** The home counts are fetched the first time a place opens. A list that failed is asked for again with the next place. */
function loadPeople() {
  if (Date.now() - placesAskedAt > 15 * 60000) loadPlaces();
  if (peopleAsked) return;
  peopleAsked = true;
  const drawn = () => { renderEvidence(); updateMap(); };
  void moduleAt("who-affected").then(async tools => {
    peopleTools = tools; homes = undefined;
    homes = await tools.loadHomes(AbortSignal.timeout(25000));
  }).catch(() => { homes = null; peopleAsked = false; }).then(drawn);
}
/** Who is inside the open alert or area. Null until the counting tool is here, or while a watershed's outline is on its way. */
function affectedBy(c: Concern) {
  if (!peopleTools) return null;
  const area = areaFor(c), outline = area ? areaTools!.areaShape(area, areaShapes) : null;
  if (area && !outline && typeof area.outline === "string") return null;
  const scope = peopleTools.affectedScope(c, area, outline), key = `${c.id}|${c.revision}|${!!area}`;
  if (typeof scope !== "string" && homes && peopleKept?.key !== key) peopleKept = { key, count: peopleTools.homesIn(scope, homes) };
  return peopleTools.affected({ scope, count: homes ? peopleKept?.count : homes, feeds });
}
const areaFor = (c: Concern) => areas.find(a => a.id === c.id);
const focusView = createFocusView({ host: $("focus-view"), back: () => navigate("watch", null), next: id => select(id), more: () => inspector.show("place"), say: () => sayPlace(),
  forecast: () => { if (focusWeather) hideForecast(); else showForecast(); }, call: () => { const c = current(), area = c && areaFor(c); return area ? bringInSections(area) : []; },
  resized: () => {} });
/** Every alert and every area to watch opens this way. Other places keep their panel. */
function focusTarget() {
  const c = current();
  return c && !privateSelection && !c.private && state.value.view === "watch" && (c.kind === "alert" || areaFor(c)) ? c : undefined;
}
/** Follows the open place: takes the map over for an alert, and gives it back as it was. Runs before the panel and the map are drawn. */
function syncFocus() {
  const c = focusTarget(), id = c?.id ?? null, left = focusId;
  if (id !== left) {
    focusId = id;
    if (focusWeather) hideForecast(false);
    layout.focus(id !== null);
    if (id !== null) { weather.suspend(); focus.request(id); }
    else {
      map?.spotlight?.(null);
      if (!current()) {
        if (state.value.selected && state.value.view === "watch") notify(`${focusName} is no longer listed. Here is the whole county.`);
        goHome();
      }
      if (weatherBefore) { const { mode, at } = weatherBefore; weatherBefore = null; if (mode !== "off") openWeather(mode, at === null ? {} : { at }); }
      // Opened from a link, before the county map had its rain: it gets it now.
      else if (!weatherOpened && openingAt !== null && !current()) openWeather("rain", { at: openingAt });
      else weather.resume();
    }
  }
  if (!c && (left !== null || !current())) { notedPlace = null; openedChange = null; }
  if (c) {
    noteSeen(c.id);
    if (id !== left) loadPeople();
    const area = areaFor(c), another = changes.find(x => x.id && x.id !== c.id && !x.ids?.includes(c.id));
    const next = another ? { id: another.id!, name: another.line } : cardTools.focusNext(cardTools.focusOrder(areas, feeds.concerns), c.id);
    focusName = c.name;
    focusView.show({ id: c.id, card: cardTools.focusCard(c, area), affected: affectedBy(c), next, toChange: !!another, change: openedChange?.id === c.id ? openedChange.change : area?.change ?? null, canCall: !!area, forecastOn, contacts: area ? [area.who, areaContactsFailed] : null });
  } else focusView.show(null);
  placeFocus();
  if (id !== null && id !== left && !$("focus-view").hidden) focusView.announce();
}
/** The card steps aside while Details is open, and on a phone the rest of the page steps aside for the card. */
function placeFocus() {
  const details = focusId !== null && !$("evidence").hidden, shown = focusId !== null && !details && !$("map-panel").hidden;
  $("focus-view").hidden = !shown;
  // On an upright phone the bar floats over the map, and sits above everything else.
  document.body.classList.toggle("phone-map", !!phone?.on && !$("map-panel").hidden && state.value.view === "watch");
  document.body.classList.toggle("one-alert", shown);
  document.body.classList.toggle("alert-open", focusId !== null);
  document.body.classList.toggle("alert-weather", focusId !== null && forecastOn);
  if (details === focusDetails) return;
  focusDetails = details;
  if (focusId !== null && !matchMedia(COMPACT_VIEW_QUERY).matches) refitFocus();
}
/** Frames the open place again, once the page has settled around it. */
const refitFocus = () => requestAnimationFrame(() => { if (focusId === null) return; focus.request(focusId); updateMap(); });
function showForecast() {
  weatherBefore ??= { mode: weather.snapshot.mode, at: weatherAt };
  openWeather("off");
  focusWeather = true;
  weather.requestAutoplay(focusId!);
  weather.syncAdvisory(true);
}
function hideForecast(redraw = true) {
  focusWeather = forecastOn = false;
  openWeather("off");
  if (redraw) { renderEvidence(); refitFocus(); }
}
/** The forecast is on once its layer opens, and off again if it fails or is closed. A layer always passes through "off" as it changes. */
function forecastMode(mode: WeatherMode) {
  if (!focusWeather) return;
  if (mode !== "off") { if (!forecastOn) { forecastOn = true; queueMicrotask(() => { renderEvidence(); refitFocus(); }); } }
  else if (forecastOn) queueMicrotask(() => { if (focusWeather && weather.snapshot.mode === "off") hideForecast(); });
}
let litTools: any, litAsked = false, litKept: { key: string; lit: ReturnType<typeof litShape> } | null = null;
/** What to light for the open place. `ready` is false while its outline or the tool that joins outlines is on its way. */
function litPlace(c: Concern) {
  const area = areaFor(c), outline = area ? areaTools!.areaShape(area, areaShapes) : null;
  const points = (area?.landmarks ?? []).map(([name, at]) => ({ name, at }));
  const color = c.kind === "alert" ? "#ff7a6b" : "#ffb84d";
  if (area && !outline) return { color, ready: typeof area.outline !== "string" || !areaShapesAsked, points: [{ name: area.name, at: area.point }], ...litCircle(area.point) };
  if (area && typeof area.outline === "string") points.push({ name: "River gauge", at: area.point });
  const shapes = outline ? [outline] : c.features.map((f: any) => f.geometry);
  if (shapes.length > 1 && !litAsked) {
    litAsked = true;
    void import("polygon-clipping").then(m => { litTools = (m as any).default ?? m; }, () => { litTools = {}; }).then(updateMap);
  }
  const ready = shapes.length < 2 || !!litTools, key = JSON.stringify([c.id, c.revision, ready, shapes.length, !!areaShapes]);
  if (litKept?.key !== key) litKept = { key, lit: litShape(shapes, litTools?.union ?? null) };
  return { color, ready, points, shape: null, mask: null, ...litKept.lit };
}
/** Lights the open place and, when asked, frames it in the room its card leaves. */
function drawFocus(c: Concern) {
  const { ready, ...lit } = litPlace(c);
  map!.spotlight?.(lit);
  if (!focus.pending || !ready) return;
  focus.resolve(c, {}, false);
  const b = lit.shape && model.geometryBounds([{ geometry: lit.shape }]);
  map!.focus((b as Bounds | null) ?? HOME, true, focusView.room(), { flat: true });
}
void loadAreaTools();
const weather = createCommandWeather({
  root, moduleAt, model, createForecastPlayback,
  getMap: () => map, ensureMap, getState: () => state.value,
  getSelection: () => current(), getTimeline: () => feeds.timeline,
  updateMap, renderEvidence, pane, requestFit: () => focus.request(current()?.id), notify, date,
  county,
  onProductChange:()=>inspector.clearReading(),
  onFrame:time=>{ if (time !== null) weatherAt = time; dayCards.frame(time); },
  covered:()=>focusId !== null && !focusWeather,
  getCreeks: creekRecords,
  getRivers: riverRecords,
  onMode:(mode,asked)=>{weatherAsked=asked;forecastMode(mode);weatherAnswers.mode(mode);dayCards.layer(mode);
    const reaches = ["rain","gust","radar","snow-forecast"].includes(mode); // layers with weather beyond the region
    if (mode === "off") setWide(false);
    $("map-wide").hidden = !reaches && !wideReturn;requestAnimationFrame(()=>map?.resize());},
});
window.addEventListener('resize',()=>{
  placeDayView();
  layout.refresh();
  if(state.value.view!=='watch')return;
  if(!matchMedia(COMPACT_VIEW_QUERY).matches||state.value.mobile==='map'){
    void ensureMap();weather.resume();
  }else weather.suspend();
});
function invalidateSearch() {
  searchGeneration++;
  searchLoading = false;
}
function clearPrivateContext() {
  inspector.clear();
  weather.invalidateScope();
  const wasPrivate = !!privateSelection || privateCamera;
  privateCamera = false;
  privateSelection = undefined;
  lastEvidence = "";
  invalidateSearch();
  referenceMatches = [];
  state.patch({ query: "" });
  $<HTMLInputElement>("find-place").value = "";
  status.clear();
  if (wasPrivate) {
    state.patch({ camera: null });
    goHome();
  }
  renderEvidence();
  updateMap();
}
const assets = (await moduleAt("command-assets")).createCommandAssets({
  onChange: (s: any) => {
    if (s.concerns !== authorizedSites) drainageTraces.clear();
    authorizedSites = s.concerns;
    inventoryChecked = s.concerns.length ? Date.now() : null;
    if (assets.pumps().length) { if (pumpReadinessEnabled) void readiness(); scheduleDrainageRain(0); }
    refreshDrainageQueue(false);
    if (
      privateSelection?.kind !== "report" &&
      privateSelection &&
      !authorizedSites.some((c) => c.id === privateSelection?.id)
    )
      privateSelection = undefined;
    const b = $("load-assets");
    b.textContent = s.loading
      ? "Loading authorized sites…"
      : "Load authorized facilities & pumps";
    $("asset-status").textContent =
      (s.error ? s.error + " " : "") +
      (s.concerns.length
        ? `${s.concerns.length} authorized inventory records loaded. Current readiness is unverified.`
        : "Private inventory not assessed.");
    lastEvidence = "";
    renderList();
    renderEvidence();
    updateMap();
  },
});
const privateController = privateModel.createCommandPrivate({
  config: eoc.EOC_CONFIG,
  onChange: (s: any) => {
    status.reconcileCaptures(s.captures);
    const nextScope = JSON.stringify([s.username || "", s.incident || ""]);
    if (privateScope !== nextScope) {
      privateScope = nextScope;
      clearPrivateContext();
    }
    privateView?.render();
    renderIncident();
    renderList();
    renderCoverage();
  },
});
// Which map to draw on (renderer.ts): the flat standard map, or the 3D county scene on ?renderer=three. The Views menu
// switches, keeping the place in the hash.
const rendererChoice: { id: RendererId; reason: RendererReason } = chooseRenderer(location.search);
function renderRendererToggle() {
  const toggle = $<HTMLAnchorElement>("renderer-toggle");
  toggle.textContent = switchLabel(rendererChoice.id);
  toggle.href = switchHref(location.pathname, location.search, location.hash, rendererChoice.id);
  // the ground choice only applies to the 3D map
  const ground = $<HTMLAnchorElement>("ground-toggle"), current = chooseGround(location.search);
  ground.hidden = rendererChoice.id !== "three";
  ground.textContent = groundSwitchLabel(current);
  ground.href = groundSwitchHref(location.pathname, location.search, location.hash, current);
}
{
  const toggle = $<HTMLAnchorElement>("renderer-toggle");
  renderRendererToggle(); addEventListener("hashchange", renderRendererToggle);
  // a new page load is needed to switch renderers; a hash-only change would not reload
  toggle.addEventListener("click", (event) => { event.preventDefault(); location.assign(toggle.href); });
  const ground = $<HTMLAnchorElement>("ground-toggle");
  ground.addEventListener("click", (event) => { event.preventDefault(); location.assign(ground.href); });
  $("print-map").addEventListener("click", (event) => { event.preventDefault(); printMap(); });
  document.querySelectorAll<HTMLAnchorElement>(".views-panel a").forEach((a) => a.addEventListener("click", () => $<HTMLDetailsElement>("views-menu").open = false));
}
privateView = privateUI.mountCommandPrivate({
  work: $("work-view"),
  briefing: $("briefing-view"),
  controller: privateController,
  team: eoc.EOC_CONFIG.teamLabel,
  onNavigate: (view: string) => navigate(view),
  onNotices: () => { renderList(); renderCoverage(); },
  onShowEvidence: (evidence: any) => {
    const id = evidence?.id, camera = evidence?.rendering?.camera;
    if (typeof id !== "string" || !feeds.reference.some((c) => c.id === id)) {
      notify("That place is not in the current watch list. Its captured details remain in this briefing.");
      return;
    }
    // The captured camera; the weather frame shown at capture is not replayed (it may no longer be current).
    if (camera) cameras.set(id, camera);
    if (state.value.selected === id && camera) map?.restore(camera);
    select(id);
  },
  onFocus: (id: any) => {
    if (typeof id === "string" && feeds.reference.some((c) => c.id === id))
      select(id);
    else if (id?.payload) {
      privateCamera = true;
      const p = id.payload,
        g = model.arcGeometry({ x: p.longitude, y: p.latitude });
      privateSelection = {
        id: "private-report",
        name: p.location || "Private field report",
        kind: "report",
        private: true,
        change: p.condition,
        time: p.observed,
        timeLabel: "Observed",
        quality: "Reported condition · review verification history in Work",
        group: 1,
        review: true,
        nextAction: p.requestedFollowup,
        features: g
          ? [
              {
                type: "Feature",
                geometry: g,
                properties: {
                  id: "private-report",
                  name: p.location,
                  kind: "facility",
                  color: "#c3b7de",
                },
              },
            ]
          : [],
        details: [p.evidence],
        evidence: [],
        links: [],
      };
      lastEvidence = "";
      focus.request();
      navigate("watch", null);
      renderEvidence();
      updateMap();
      pane("details");
    }
  },
});
function privateTasks(): Concern[] {
  const s = privateController.state;
  if (!s.username || !s.incident || s.loading) return [];
  const tasks = privateModel
    .taskRows(s.records)
    .filter((r: any) => r.group !== "Completed or canceled")
    .map((r: any) => {
      const p = r.record.payload,
        place = feeds.reference.find((c) => c.id === p.publicPlaceId);
      return {
        id: "private-task:" + r.record.id,
        kind: "private",
        private: true,
        name: p.location || p.title,
        change: p.title,
        time: p.due,
        timeLabel: "Due",
        quality: r.conflict ? "Conflicting versions" : r.group,
        review: true,
        group: 2,
        nextAction: `${p.owner || "Unassigned"} · ${p.nextReview}`,
        features: place?.features || [],
        evidence: [],
        details: [p.evidence || "No progress evidence recorded"],
        links: [],
      };
    });
  const outreach = (privateView?.pioNotices() ?? []).map((n: any) => ({
    id: "private-pio:" + n.key, kind: "private", private: true,
    name: n.location, change: n.change, time: n.sourceTime, timeLabel: "Recorded",
    quality: n.category === "Overdue follow-ups" ? "Overdue" : n.verification,
    review: true, group: 2, nextAction: `${n.owner || "Unassigned"} · ${n.nextReview}`,
    features: [], evidence: [], details: ["PIO review cue · approved message unchanged"], links: [],
  }));
  return [...tasks, ...outreach];
}
const current = (): Concern | undefined =>
  privateSelection ||
  feeds.reference.find((c) => c.id === state.value.selected) ||
  referenceResults.get(state.value.selected || "");
function notify(text: string, captureId?: string) {
  status.show(text, captureId);
}
function navigate(
  view: string,
  selected: string | null = state.value.selected,
) {
  invalidateSearch();
  const params = new URLSearchParams();
  if (selected) params.set("place", selected);
  location.hash = `/${view}${params.size ? "?" + params : ""}`;
}
function pane(value: string) {
  layout.pane(value);
  state.patch({ mobile: value });
  document.body.dataset.pane = value;
  document
    .querySelectorAll<HTMLButtonElement>("[data-pane]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.pane === value)),
    );
  if (value === "map" && state.value.view === 'watch') {
    void ensureMap();
    weather.resume();
  } else if (state.value.view !== 'watch' || matchMedia(COMPACT_VIEW_QUERY).matches) weather.suspend();
  map?.resize();
}
function route() {
  invalidateSearch();
  const next = model.routeState(location.hash);
  const changed = next.selected !== state.value.selected;
  if (changed && state.value.selected && state.value.camera) {
    if (focus.canCache(state.value.selected)) cameras.set(state.value.selected, state.value.camera);
    else cameras.delete(state.value.selected);
  }
  if (next.selected) privateSelection = undefined;
  state.patch(next);
  if (changed) {
    const saved = cameras.get(next.selected || "");
    if (saved && !focusTarget() && !(focus.pending && current()?.kind === "alert")) {
      state.patch({ camera: saved });
      map?.restore(saved);
      focus.cancel(next.selected || undefined);
    } else focus.request(next.selected || undefined);
  }
  document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => {
    if (b.dataset.view === next.view) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  for (const view of ["watch", "work", "briefing"])
    $(view + "-view").hidden = next.view !== view;
  layout.refresh();
  renderIncident();
  document.querySelector<HTMLElement>(".mobile-panes")!.hidden =
    next.view !== "watch";
  if (next.view !== "watch") weather.suspend();
  else {
    weather.resume();
    map?.resize();
    if (
      !matchMedia(COMPACT_VIEW_QUERY).matches ||
      state.value.mobile === "map"
    )
      void ensureMap();
  }
  renderList();
  renderEvidence();
  updateMap();
  syncAdvisoryWeather();
}
window.addEventListener("hashchange", route);
document
  .querySelectorAll<HTMLButtonElement>("[data-view]")
  .forEach((b) => (b.onclick = () => navigate(b.dataset.view!)));
document
  .querySelectorAll<HTMLButtonElement>("[data-pane]")
  .forEach((b) => (b.onclick = () => {
    if(b.dataset.pane==='details'&&!inspector.panel)inspector.show(current()?'place':'weather',false);
    pane(b.dataset.pane!);
  }));
document
  .querySelectorAll<HTMLButtonElement>("[data-place]")
  .forEach((b) => (b.onclick = () => select(b.dataset.place!)));
/** What the reader tapped, where its record goes by another name. */
let openedAs: { id: string; name: string } | null = null;
function select(id: string) {
  if (openedAs?.id !== id) openedAs = null;
  touched = true;
  const alone = areas.some(a => a.id === id) || feeds.concerns.some(c => c.id === id && c.kind === "alert");
  if (alone) inspector.hide();
  else {
    inspector.show('place',false);
    if(!matchMedia(COMPACT_VIEW_QUERY).matches)pane('details');
    weather.requestAutoplay(id);
  }
  invalidateSearch();
  const site = [...authorizedSites, ...privateTasks()].find((c) => c.id === id);
  if (site) {
    privateCamera = true;
    privateSelection = site;
    focus.request(id);
    lastEvidence = "";
    navigate("watch", null);
    renderEvidence();
    updateMap();
    pane("details");
    return;
  }
  privateSelection = undefined;
  privateCamera = false;
  focus.request(id);
  lastEvidence = "";
  navigate("watch", id);
  if (state.value.selected === id) {
    renderEvidence();
    updateMap();
    syncAdvisoryWeather(true);
  }
  if (alone) pane("map");
  else if (matchMedia(COMPACT_VIEW_QUERY).matches) {
    const clicked = feeds.reference.find((c) => c.id === id) ?? referenceResults.get(id);
    pane((["alert", "burn-scar"].includes(clicked?.kind || "") || ["sandbags", "cameras", "dwr-flood-fight", "waze", "calls", "creek-sensors"].includes(clicked?.id || "")) && (clicked?.features.length || clicked?.kind === "alert" && model.advisoryForecastMode(clicked)) ? "map" : "details"); // an alert's weather is on the map even when NWS sent no outline
  }
}
$("search").onsubmit = (e) => {
  e.preventDefault();
  state.patch({ query: $<HTMLInputElement>("find-place").value.trim() });
  showAll = true;
  renderList();
};
$<HTMLInputElement>("find-place").oninput = () => {
  state.patch({ query: $<HTMLInputElement>("find-place").value.trim() });
  void searchReferences();
  renderList();
};
$<HTMLSelectElement>("concern-filter").onchange = () => {
  state.patch({ filter: $<HTMLSelectElement>("concern-filter").value });
  renderList();
};
$("show-all").onclick = () => {
  showAll = !showAll;
  renderList();
};
const category = [
  "Official agency alert",
  "Reported impact",
  "Follow-up due",
  "Planning review",
];
async function searchReferences() {
  const epoch = ++searchGeneration;
  const q = state.value.query;
  referenceMatches = [];
  if (q.length < 2) {
    searchLoading = false;
    return;
  }
  searchLoading = true;
  try {
    const rows = await referenceSearch.find(q);
    if (epoch === searchGeneration) referenceMatches = rows;
  } catch {
    if (epoch === searchGeneration)
      notify(
        "Reference names could not be checked. Loaded conditions remain searchable.",
      );
  } finally {
    if (epoch === searchGeneration) {
      searchLoading = false;
      renderList();
    }
  }
}
/** One card per NWS product, one line per alert: when, then where in Fresno County. Each line opens its own alert. */
function alertCard(alerts: Concern[]) {
  const card = el("div", undefined, "alert-card");
  card.append(el("span", category[alerts[0].group] || "Reference", "kind"), el("strong", alerts[0].name));
  for (const c of alerts) {
    const line = button("", () => select(c.id), "alert-line");
    line.setAttribute("aria-pressed", String(c.id === state.value.selected));
    line.append(el("span", c.name + ": ", "sr-only"), el("b", alertList.alertWhen(c)), el("span", alertList.alertWhere(c)));
    // The usual "Official NWS Warning" repeats the heading; anything else is a caution that belongs to this alert.
    if (!/^Official NWS /.test(c.quality)) line.append(el("span", c.quality, "quality"));
    card.append(line);
  }
  return card;
}
const PLACES_CHECK = "Care & evacuation context";
let placesAsked = false, placesAskedAt = 0;
function loadPlaces() {
  placesAsked = true; placesAskedAt = Date.now();
  $("load-places").textContent = "Refreshing care & evacuation context…";
  void collector.loadPlaces();
}
function renderList() {
  const q = state.value.query.toLowerCase(),
    filter = state.value.filter;
  let rows: Concern[] = model
    .orderedConcerns(
      q
        ? [...feeds.reference, ...authorizedSites, ...privateTasks()]
        : [...feeds.concerns, ...privateTasks()],
    )
    .filter(
      (c: Concern) =>
        (filter === "all" || c.kind === filter) &&
        (!q || `${c.name} ${c.change}`.toLowerCase().includes(q)),
    );
  const target = $("attention-list");
  target.replaceChildren();
  // Until the first check of every source finishes, hold room for the five cards the list shows, so concerns arriving
  // one source at a time fill the space instead of pushing the page down under the reader (layout shift).
  if (!feeds.loading && feeds.reference.length) firstCheckDone = true;
  target.classList.toggle("reserve", !firstCheckDone && !q && !showAll && filter !== "private");
  if (filter === "private") {
    const s = privateController.state;
    if (!s.username)
      target.append(el("p", "Sign in to view private follow-ups.", "empty"));
    else if (!s.incident)
      target.append(
        button("Choose an incident in Work", () => navigate("work")),
      );
    else {
      const tasks = privateModel
        .taskRows(s.records)
        .filter((r: any) => r.group !== "Completed or canceled");
      for (const t of tasks.slice(0, showAll ? tasks.length : 5)) {
        const b = button("", () => navigate("work"), "concern");
        b.append(
          el(
            "strong",
            t.record.payload.title || t.record.payload.location || "Follow-up",
          ),
          el("span", t.group, "kind"),
          el(
            "span",
            `${t.record.payload.owner || "Unassigned"} · ${date(t.record.payload.due)}`,
            "when",
          ),
        );
        target.append(b);
      }
      if (!tasks.length)
        target.append(
          el(
            "p",
            "No outstanding follow-ups returned for this incident.",
            "empty",
          ),
        );
    }
    $("show-all").hidden = true;
    return;
  }
  $("list-title").textContent = q ? "Matching places" : "Needs attention";
  // Areas past a limit lead the list, and do not come up a second time further down.
  const shown = q ? [] : areas.filter(a => filter === "all" || filter === (a.id.startsWith("river:") ? "river" : "burn-scar"));
  const unchecked = !q && (filter === "all" || filter === "river") && !!feeds.errors["River & reservoir evidence"];
  const scarsUnchecked = !q && filter === "all" && !!feeds.errors["Burn scar rain check"];
  if (shown.length || unchecked || scarsUnchecked) target.append(el("h3", "Areas to watch", "alert-stage"));
  if (unchecked) target.append(el("p", "River and creek levels could not be checked, so an area past its limit may be missing here.", "quality"));
  if (scarsUnchecked) target.append(el("p", "Forecast rain over the burn scars could not be checked, so a scar at risk may be missing here.", "quality"));
  for (const area of shown) {
    const b = button("", () => select(area.id), "concern watch-area");
    b.setAttribute("aria-pressed", String(area.id === state.value.selected));
    b.append(el("strong", area.name), el("span", area.reason, "reason"),
      ...(area.who.bringIn.length ? [el("span", `Bring in: ${area.who.bringIn.map(a => a.short).join(", ")}`, "when")] : []));
    target.append(b);
  }
  if (shown.length) rows = rows.filter(c => !shown.some(a => a.id === c.id));
  if (!q && (filter === "all" || filter === "road")) target.append(...stateRoadView.section(state.value.selected));
  const reported = !q && (filter === "all" || filter === "waze") ? reportView.section(state.value.selected) : [];
  target.append(...reported);
  if (reported.length) { const covered = reportView.covered(); rows = rows.filter(c => !covered.has(c.id)); }
  const now = Date.now(), cards: Concern[][] = alertList.groupAlerts(alertList.rankAlerts(rows, now));
  let stage = "";
  for (const card of cards.slice(0, showAll || q ? cards.length : 5)) {
    const c = card[0];
    if (c.kind === "alert") {
      // The card's first alert is its earliest stage, so a product already in effect is never listed under Inbound.
      const next = alertList.alertStage(c, now) === "now" ? "In effect now" : "Inbound";
      if (next !== stage) target.append(el("h3", stage = next, "alert-stage"));
      target.append(alertCard(card)); continue;
    }
    const b = button("", () => select(c.id), "concern");
    b.setAttribute("aria-pressed", String(c.id === state.value.selected));
    b.append(
      el("span", category[c.group] || "Reference", "kind"),
      el("strong", c.name),
      ...(c.utilityUpdate ? [el("span", `${c.utilityUpdate.publisher}: ${c.utilityUpdate.text}`, "utility-update")] : []),
      ...utilityFacts(c, true),
      el("span", c.change, "reason"),
      ...(c.kind === "city" || c.kind === "cities" ? [] : [el("span", `${c.utilityUpdate ? "Utility updated · " : ""}${c.time ? date(c.time) : "Time not supplied"}`, "when")]),
      el("span", c.quality, "quality"),
    );
    if ((shown.length || reported.length) && stage !== "Other concerns") target.append(el("h3", stage = "Other concerns", "alert-stage"));
    target.append(b);
  }
  if (q) {
    for (const r of referenceMatches) {
      const b = button(
        "",
        () => {
          const epoch = ++searchGeneration;
          notify("Loading selected outline…");
          void referenceSearch
            .select(r)
            .then((c: Concern) => {
              if (epoch !== searchGeneration) return;
              referenceResults.set(c.id, c);
              status.clear();
              select(c.id);
            })
            .catch(() => {
              if (epoch === searchGeneration)
                notify("Selected outline could not be loaded.");
            });
        },
        "concern",
      );
      b.append(
        el("strong", r.name),
        el(
          "span",
          r.kind === "waterbody"
            ? "Lake / reservoir outline"
            : r.kind === "waterway"
              ? "Waterway reference"
              : "Road reference",
          "when",
        ),
      );
      target.append(b);
    }
    if (searchLoading)
      target.append(el("p", "Checking reference names…", "empty"));
  }
  // Evacuation zones and care homes load when someone asks for them. Until then, "none" would be untrue.
  if (!q && (filter === "zone" || filter === "care")) {
    if (!feeds.checked[PLACES_CHECK] && !feeds.errors[PLACES_CHECK] && !placesAsked) loadPlaces();
    const what = filter === "zone" ? "evacuation zones" : "care homes", checked = feeds.checked[PLACES_CHECK];
    if (feeds.errors[PLACES_CHECK]) target.append(el("p", `The ${what} could not be checked. This does not mean there are none.`, "empty"), button("Try again", loadPlaces));
    else if (!checked) target.append(el("p", `Loading ${what}. Not checked yet.`, "empty"));
    else if (!rows.length) target.append(el("p", filter === "zone" ? `No zone is marked with an evacuation order or warning. Checked ${date(checked)}. Confirm with the Sheriff.` : `No care home is inside a mapped evacuation or outage area or near a recent road record. Checked ${date(checked)}.`, "empty"));
  } else if (!rows.length && !shown.length && !reported.length && !referenceMatches.length && !searchLoading)
    target.append(
      el(
        "p",
        feeds.loading
          ? "Checking sources…"
          : q
            ? "No matching place returned. Try a river or reservoir name."
            : "No concerns returned for this filter. Coverage is shown below; this is not a declaration of safe conditions.",
        "empty",
      ),
    );
  $("show-all").hidden = cards.length <= 5 || !!q;
  $("show-all").textContent = showAll
    ? "Show first five"
    : `Show all ${rows.length} concerns`;
}
function utilityFacts(c: Concern, compact = false) {
  const u = c.utilityUpdate;
  if (!u) return [];
  const tag = compact ? "span" : "p";
  const rows = [
    el(tag, `Estimated restoration: ${u.restoration.label}`, "utility-fact"),
    el(tag, `Customers reported: ${u.customers === null ? "Not supplied" : u.customers.toLocaleString("en-US")}`, "utility-fact"),
  ];
  if (u.estimateChange) {
    rows.push(el(tag, u.estimateChange.type === "conflict" ? "Conflicting restoration estimates — review" : "Restoration estimate changed — review", "estimate-review"));
    if (!compact) rows.push(el("p", `Previously: ${u.estimateChange.previous}. Detected ${date(u.estimateChange.detected)} while this page was open.`, "utility-fact"));
  }
  if (u.restoration.passed) rows.push(el(tag, "Estimate has passed · restoration unconfirmed", "estimate-review"));
  return rows;
}
function nearby(c: Concern): Concern[] {
  if (c.kind === "alert") return model.advisoryContext(c, [...feeds.reference, ...authorizedSites]);
  if (c.trigger?.relatedIds?.length) {
    const byId = new Map(feeds.reference.map(entry => [entry.id, entry]));
    return c.trigger.relatedIds.flatMap(id => byId.has(id) ? [byId.get(id)!] : []);
  }
  const b = model.geometryBounds(c.features);
  if (!b) return [];
  const pad = 0.05,
    search = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
  return [...feeds.reference, ...authorizedSites]
    .filter(
      (r) =>
        r.id !== c.id &&
        ((["road", "care", "power"].includes(r.kind) && r.review) || r.private),
    )
    .filter((r) => {
      const q = model.geometryBounds(r.features);
      return (
        q &&
        q[0] <= search[2] &&
        q[2] >= search[0] &&
        q[1] <= search[3] &&
        q[3] >= search[1]
      );
    })
    .slice(0, 8);
}
function chart(e: any) {
  const section = el("section", undefined, "chart");
  section.append(el("h3", e.label));
  const value = el(
    "div",
    Number.isFinite(e.value)
      ? e.value.toLocaleString("en-US", { maximumFractionDigits: 2 })
      : "Unavailable",
    "value",
  );
  value.append(el("small", " " + (e.units || "")));
  section.append(value);
  const points = e.points || [];
  if (points.length > 1) {
    const x0 = points[0].time,
      x1 = points.at(-1).time,
      values = points.map((p: any) => p.value),
      lo = Math.min(...values),
      hi = Math.max(...values);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 300 90");
    svg.setAttribute("role", "img");
    svg.setAttribute(
      "aria-label",
      `${e.label}: ${date(x0)} to ${date(x1)}, range ${lo} to ${hi} ${e.units}.`,
    );
    const line = document.createElementNS(svg.namespaceURI, "polyline");
    line.setAttribute(
      "points",
      points
        .map(
          (p: any) =>
            `${10 + (280 * (p.time - x0)) / (x1 - x0 || 1)},${72 - (60 * (p.value - lo)) / (hi - lo || 1)}`,
        )
        .join(" "),
    );
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "#9cdae1");
    line.setAttribute("stroke-width", "2");
    svg.append(line);
    section.append(
      svg,
      el(
        "p",
        `${date(x0)} → ${date(x1)} · ${lo.toLocaleString()}–${hi.toLocaleString()} ${e.units}`,
      ),
    );
  }
  section.append(el("p", `${e.quality} · ${date(e.time)}`));
  if (e.end) section.append(el("p", `Valid through ${date(e.end)}`));
  if (e.issued) section.append(el("p", `Forecast issued ${date(e.issued)}`));
  return section;
}
/** Rain on the way to each creek, and whether its high ground gets rain or snow. */
function basinSection(basins: NonNullable<Concern["basins"]>) {
  const section = el("section", undefined, "next-step creek-ranges"), table = el("table"), head = el("tr");
  for (const label of ["Creek basin", "Rain, next 3 days", "Freezing level"]) { const th = el("th", label); th.setAttribute("scope", "col"); head.append(th); }
  table.append(head);
  for (const b of basins) {
    const row = el("tr"), name = el("th", b.name);
    name.setAttribute("scope", "row");
    row.append(name, el("td", b.total), el("td", b.freezing));
    table.append(row);
  }
  section.append(el("h3", "Rain headed for the creek"), table);
  // One line when every basin gets the same answer.
  const same = basins.length > 1 && basins.every(b => b.snowText === basins[0].snowText);
  if (same) section.append(el("p", basins[0].snow === "rain" ? "Rain is expected all the way to the top of every basin." : basins[0].snowText));
  else for (const b of basins) section.append(el("p", basins.length > 1 ? `${b.name}: ${b.snowText}` : b.snowText));
  const more = el("details");
  more.append(el("summary", "Day by day"));
  for (const b of basins) {
    if (basins.length > 1) more.append(el("h4", b.name));
    if (b.heaviest) more.append(el("p", b.heaviest));
    const list = el("ul");
    list.append(...b.days.map(day => el("li", day)));
    more.append(list, el("p", `Highest ground is about ${b.top.toLocaleString("en-US")} ft.`));
  }
  more.append(el("p", `Days start at 4 AM. Rain is CNRFC's average over the basin. Snow usually falls to about 1,000 ft below the freezing level. Issued ${date(basins[0].issued)}.`, "when"),
    link("CNRFC basin forecast", "https://www.cnrfc.noaa.gov/awipsProducts/RNOHD6RSA.php"));
  section.append(more);
  return section;
}
/** The main forecast beside the level only about 1 in 10 CNRFC model runs go above. */
function rangeSection(ranges: NonNullable<Concern["ranges"]>) {
  const section = el("section", undefined, "next-step creek-ranges"), table = el("table"), head = el("tr");
  for (const label of ["Creek", "Forecast high", "1 in 10 high"]) { const th = el("th", label); th.setAttribute("scope", "col"); head.append(th); }
  table.append(head);
  for (const r of ranges) {
    const row = el("tr"), name = el("th");
    name.setAttribute("scope", "row");
    name.append(link(r.name, r.url));
    // Flow and height on their own lines, so neither breaks in the middle on a phone.
    const cell = (text: string) => { const td = el("td"); td.append(...text.split(" · ").map(part => el("div", part))); return td; };
    row.append(name, cell(r.forecast), cell(r.high));
    table.append(row);
  }
  section.append(el("h3", "How high it could go"), table);
  for (const r of ranges) {
    if (r.action) section.append(el("p", `${r.name}: ${r.action}`));
    if (r.over) section.append(el("p", `${r.name}: the main forecast is already higher than about 9 in 10 of the runs.`));
  }
  section.append(el("p", `About 1 in 10 of CNRFC's model runs peak above the last column by ${date(ranges[0].end)}. Unofficial, and it covers weather uncertainty only.`, "quality"));
  const more = el("details");
  more.append(el("summary", "When the runs peak"));
  for (const r of ranges) more.append(el("p", r.peak
    ? `${r.name}: half of the ${r.runs} runs peak between ${date(r.peak.from)} and ${date(r.peak.to)}.`
    : `${r.name}: most of the ${r.runs} runs keep the creek dry or nearly dry.`));
  more.append(el("p", `Model run ${date(ranges[0].cycle)}. CNRFC posts a new one about 10 AM each day.`, "when"));
  section.append(more);
  return section;
}
/** The few numbers that open a river's Details; null for any place the Rivers layer does not draw. */
function riverGlance(c: Concern) {
  if (c.kind !== "river" || !riverTools) return null;
  const reading = (match: (e: any) => boolean) => c.evidence.find(match) as any;
  const rain = reading(e => /^Rain forecast/.test(e.label)), below = reading(e => /below Pine Flat/i.test(e.label));
  return riverTools.riverGlance(c.id, riverRecords(), { rain: rain?.value ?? null, below: below ? { value: below.quality === "Observed" ? below.value : null } : null });
}
/** One line per agency or place: its name over what it does here. A place Command knows opens its own panel. */
function areaRows(title: string, rows: Array<{ name: string; role: string; phone?: string | null; afterHours?: string | null; id?: string | null }>) {
  const section = el("section", undefined, "area-rows");
  section.append(el("h3", title));
  for (const { name, role, phone, afterHours, id } of rows) {
    const open = !!id && (areas.some(a => a.id === id) || feeds.reference.some(r => r.id === id));
    const row = open ? button("", () => select(id!), "area-row") : el("div", undefined, "area-row"), note = el("span", role);
    for (const [number, when] of [[phone, " · "], [afterHours, ", after hours "]]) if (number) {
      const call = el("a", number) as HTMLAnchorElement;
      call.href = "tel:" + number.replace(/\D/g, "");
      note.append(when!, call);
    }
    row.append(el("strong", name), note);
    section.append(row);
  }
  return section;
}
function bringInSections(area: WatchArea) {
  const { bringIn, cities, note } = area.who;
  if (!bringIn.length) return [el("p", areaContactsFailed ? "The list of who to bring in could not be loaded." : "Loading who to bring in…", "quality")];
  return [areaRows("Bring in now", bringIn), ...(cities.length ? [areaRows("Cities affected", cities)] : []), ...(note ? [el("p", note, "area-note")] : [])];
}
/** Day by day, the official rating over our own estimate. */
function levelTables({ note: differ, days, rows }: NonNullable<WatchArea["levels"]>) {
  return [...rows.map(({ name, note, cells }) => {
    const box = el("div", undefined, "day-levels"), table = el("table"), head = el("tr"), body = el("tr");
    box.append(el("strong", name), el("small", note));
    if (!cells.length) return box;
    table.setAttribute("aria-label", name);
    for (const day of days) { const cell = el("th", day); cell.setAttribute("scope", "col"); head.append(cell); }
    for (const { text, level } of cells) { const cell = el("td", text); if (level !== null) cell.dataset.level = String(level); body.append(cell); }
    table.append(head, body); box.append(table);
    return box;
  }), ...(differ ? [el("p", differ, "area-note")] : [])];
}
/** Cameras worth opening for an area or a creek, chosen by hand in camera-watchlist.json. */
function camerasFor(area: WatchArea | undefined, c: Concern) {
  const places = feeds.reference.find(r => r.id === "cameras")?.cameraPlaces;
  return places?.[area?.key ?? ""] ?? places?.[c.id] ?? [];
}
const insideSection = (inside: WatchArea[]) => areaRows("Where it matters most", inside.map(a => ({ id: a.id, name: a.name, role: a.reason })));
const OWNERS_TITLE = "Who owns, who runs, who leads";
/** Owner, operator and emergency lead are three different jobs, so each keeps its own words. */
function ownersFold(who: WhoToCall, open: boolean) {
  const fold = el("details", undefined, "river-fold") as HTMLDetailsElement;
  fold.dataset.fold = OWNERS_TITLE; fold.open = open;
  fold.append(el("summary", OWNERS_TITLE));
  for (const { what, owns, runs } of who.owners) {
    const item = el("div", undefined, "area-row");
    item.append(el("strong", what), el("span", owns === runs ? `Owns and runs: ${owns}` : `Owns: ${owns}`), ...(owns === runs ? [] : [el("span", `Runs: ${runs}`)]));
    fold.append(item);
  }
  fold.append(el("p", who.lead), el("p", "From published sources, not an official County call list.", "quality"), ...who.sources.map(s => link(s.label, s.url)));
  return fold;
}
// A section opened near the foot of a panel would otherwise open where nobody sees it.
for (const id of ["evidence", "attention"]) $(id).addEventListener("click", event => {
  const fold = (event.target as Element).closest("summary")?.parentElement as HTMLDetailsElement | null;
  if (fold && !fold.open) requestAnimationFrame(() => requestAnimationFrame(() => fold.scrollIntoView({ block: "nearest" })));
});
let evidenceId = "";
const cameraPanel = createCameraPanel({ tools: referenceTools, select });
const cityPanel = createCityPanel({ tools: cityTools, moduleAt, feeds: () => feeds, watching: () => ({ areas, contacts: areaContacts }), backdrop: async signal => {
    const rivers = await loadRiverTools();
    const [outline, lines] = await Promise.all([county, rivers.loadRiverLines(signal).catch(() => null)]);
    return { county: outline, rivers: lines };
  }, select, notify,
  changed: id => { if (current()?.id === id) renderEvidence(); } });
function renderEvidence() {
  syncFocus();
  const c = current();
  // A link can arrive before the areas are known. Its place waits for them, so Details does not flash open first.
  const arriving = c?.id === arrivedAt && !touched && !firstCheckDone && ["river", "burn-scar"].includes(c.kind);
  inspector.selection(c?.id??null, focusId !== null || arriving);
  if (!c) {
    cameraPanel.clear();
    lastEvidence = "";
    inspector.name("");
    $("evidence-content").replaceChildren(el('p','Select a concern, map feature or search result to inspect it.'));
    return;
  }
  const area = areaFor(c), known = riverGlance(c);
  // A river that is not an area to watch has no card, so its panel says what changed.
  if (c.kind === "river" && focusId === null && !arriving) noteSeen(c.id);
  const change = openedChange?.id === c.id && !area ? openedChange.change : null;
  // An area past its limit opens with why, then who to bring in, whatever else is known about it.
  const city = cityPanel.glance(c), reached = cityPanel.affected(c);
  const alert = alertList.alertGlance(c), glance = alert ?? (c.kind === "camera" ? { title: c.name, headline: null, rows: [] } : null) ?? (area ? { title: area.name, headline: area.headline, rows: area.rows ?? known?.rows ?? [] } : known ?? city ?? (c.report ? { title: c.name, headline: c.report.headline, rows: c.report.rows } : null) ?? (c.stateRoad ? { title: c.name, headline: c.stateRoad.headline, rows: c.stateRoad.rows } : null));
  const who = areaTools?.whoToCall(areaContacts, c.id) ?? null;
  const inside = c.kind === "alert"
    ? areas.filter(a => areaTools!.alertsFor([c], [{ name: a.name, at: a.point, shape: areaTools!.areaShape(a, areaShapes) }])[0]?.reaches.length) : [];
  const people = focusId === c.id ? affectedBy(c) : null;
  const cameras = c.cameras ?? camerasFor(area, c), pictures = cameraPanel.section(c.id, cameras, c.kind !== "camera");
  const signature = JSON.stringify([
    c.id,
    openedAs?.name,
    cameras,
    c.revision,
    c.change,
    c.quality,
    c.utilityUpdate,
    c.guidance,
    advisoryRoadContext?.id === c.id ? [advisoryRoadContext.status, advisoryRoadContext.matched,
      advisoryRoadContext.unmatched, advisoryRoadContext.failed, advisoryRoadContext.limited] : null,
    c.trigger,
    glance,
    c.report && reportView.markOf(c),
    people,
    change,
    area,
    who,
    areaContactsFailed,
    inside.map(a => [a.id, a.reason]),
    who?.cities.map(city => feeds.reference.some(r => r.id === city.id)),
    c.mapGap,
    c.ranges,
    c.basins,
    c.memberIds,
    c.cityIds?.map(id => feeds.reference.find((r: Concern) => r.id === id)?.change),
    reached,
    c.watershed ? weather.snowSummaryFor(c.watershed) : null,
    c.evidence,
    c.releaseTrend ? [c.releaseTrend.release.observed.length, c.releaseTrend.gauges.map(g => g.observed.length)] : null,
    c.private && (c.kind === "pump" || c.kind === "asset") ? feeds.reference.filter((r: Concern) => r.kind === "power").map((r: Concern) => [r.id, r.change]) : null,
    c.forecastReview ? [c.forecastReview.checked, c.forecastReview.review, c.forecastReview.complete, c.forecastReview.items.map(i => i.value)] : null,
    nearby(c).map((r: Concern) => [r.id, r.change, r.time, r.quality]),
  ]);
  if (lastEvidence === signature) return;
  lastEvidence = signature;
  inspector.name((openedAs?.id === c.id ? openedAs.name : null) ?? glance?.title ?? c.name, c.kind === "alert" ? alertSwatch(alertList.nwsAlertColor(c.name)) : null);
  const out = $("evidence-content");
  // A new reading redraws the panel: keep the sections open that the reader opened.
  const opened = new Set(evidenceId === c.id ? [...out.querySelectorAll<HTMLDetailsElement>("details.river-fold[open]")].map(d => d.dataset.fold) : []);
  evidenceId = c.id;
  /** On a river or an alert the key facts come first and everything else waits behind its title. Elsewhere sections stay as they are. */
  const put = (title: string, ...nodes: Node[]) => {
    if (!glance) { out.append(...nodes); return; }
    if (!nodes.length) return;
    const fold = el("details", undefined, "river-fold") as HTMLDetailsElement;
    fold.dataset.fold = title; fold.open = opened.has(title);
    fold.append(el("summary", title), ...nodes);
    out.append(fold);
  };
  if (glance) {
    const tableOf = (rows: CityRow[]) => {
      const table = el("table", undefined, "river-glance");
      for (const { label, value, note, open, url, hot } of rows) {
        const row = el("tr", undefined, hot ? "hot" : undefined), name = el("th", label), cell = el("td");
        cell.append(open ? button(value, () => select(open), "row-open") : url ? link(value, url) : value);
        name.setAttribute("scope", "row");
        if (note) cell.append(el("small", note));
        row.append(name, cell);
        table.append(row);
      }
      return table;
    };
    out.replaceChildren(...(glance.headline ? [el("p", glance.headline, "summary")] : []),
      ...(area?.levels ? levelTables(area.levels) : []),
      ...(area ? [...bringInSections(area), ...reportButton(area)] : []), ...(pictures && (area || c.kind === "camera") ? [pictures] : []), ...(inside.length ? [insideSection(inside)] : []),
      ...(glance.rows.length ? [tableOf(glance.rows as CityRow[])] : []),
      ...(people?.rows.length ? [el("h3", people.label), tableOf(people.rows)] : []), ...(people?.gaps ? [el("p", people.gaps, "quality")] : []),
      // An official alert says so in its title; anything else about its standing stays in view.
      ...(city || c.report || c.stateRoad || alert && c.quality.startsWith("Official NWS ") ? [] : [el("p", area?.quality ?? (alert ? c.quality : `${c.change} · ${c.quality}`), "quality")]));
    for (const { title, lines, links = [] } of area?.folds ?? []) put(title, ...lines.map(line => el("p", line)), ...links.map(l => link(l.label, l.url)));
  } else out.replaceChildren(
    ...(c.utilityUpdate ? [el("p", `${c.utilityUpdate.publisher}: ${c.utilityUpdate.text}`, "utility-update")] : []),
    ...utilityFacts(c),
    ...(c.change === c.name ? [] : [el("p", c.change, "summary")]),
    el("p", c.quality, "quality"),
  );
  if (c.report) out.append(...reportView.actions(c, c.report.ask === "Caltrans" ? areaContacts?.agencies.caltrans?.phone : undefined));
  if (change) out.prepend(...changeWords(change));
  if (city) {
    out.append(cityPanel.copyButton(c), cityPanel.pdfButton([c.id], c.name));
    put("Read the briefing", ...cityPanel.briefing(c));
    put("City Facebook page", ...cityPanel.facebook(c, () => out.querySelector<HTMLDetailsElement>('[data-fold="City Facebook page"]')));
  }
  if (c.cityIds) out.append(cityPanel.pdfButton(c.cityIds, "Fresno County cities"), cityPanel.list(c.cityIds, true));
  if (reached) put(reached.title, ...(reached.note ? [el("p", reached.note, "when")] : []), cityPanel.list(reached.ids, true));
  if (c.utilityUpdate) out.append(el("p", `Utility updated · ${date(c.time)}`, "when"));
  if (c.guidance && alert) {
    const g = c.guidance, whole = (c.alertText || "").split(/\n\s*\n/).map(part => part.replace(/\s+/g, " ").trim()).filter(Boolean);
    put("Full NWS text", ...(whole.length ? whole : [g.what, g.impacts, g.when].filter(Boolean)).map(part => el("p", part)),
      el("p", `${g.publisher} · issued ${date(g.issued)} · ${c.timeLabel?.toLowerCase()} ${date(c.time)}`, "when"),
      ...c.links.map(l => link(l.label, l.url)));
    put("Affected places and instructions", ...[g.where, g.instruction, g.source && "NWS source · " + g.source].filter(Boolean).map(part => el("p", part)));
  } else if (c.guidance) {
    const g = c.guidance, guidance = el("section", undefined, "nws-guidance");
    guidance.append(el("h3", "NWS expects"), el("p", g.what));
    if (g.impacts) guidance.append(el("h3", "Potential impacts"), el("p", g.impacts));
    guidance.append(el("p", g.when || `${date(c.alertTiming?.start)} → ${date(c.alertTiming?.end)}`, "when"));
    guidance.append(el("p", `${g.publisher} · issued ${date(g.issued)}`, "when"));
    for (const tag of g.tags) guidance.append(el("p", `${tag.label} · ${tag.value}`, "quality"));
    const instructions = el("details");
    instructions.append(el("summary", "Affected places & NWS instructions"));
    if (g.where) instructions.append(el("p", g.where));
    if (g.instruction) instructions.append(el("p", g.instruction));
    if (g.source) instructions.append(el("p", "NWS source · " + g.source));
    for (const l of c.links) instructions.append(link(l.label, l.url));
    guidance.append(instructions);
    out.append(guidance);
  }
  if (c.mapGap) out.append(el("p", c.mapGap, "quality"));
  // Quiet water keeps its cameras behind a title: nothing loads until it is opened.
  if (pictures && !area && c.kind !== "camera") put("Cameras nearby", pictures);
  const trend = c.releaseTrend && releaseTrendSection(c.releaseTrend, date);
  if (trend && !glance) out.append(trend);
  if (c.kind === "power" && c.powerRow) out.append(powerSection(c));
  if (c.kind === "power-line" && c.networkGeometry) out.append(nearbySection([c.networkGeometry]));
  if (c.forecastReview && !glance) out.append(forecastSection(c.forecastReview));
  if (c.private && (c.kind === "pump" || c.kind === "asset")) out.append(sitePowerSection(c));
  if (c.private && c.kind === "pump") out.append(...(pumpReadinessEnabled ? [readinessSection(c)] : []), drainageSection(c));
  if (c.trigger?.lines.length) {
    const trigger = el("section", undefined, "next-step");
    trigger.append(el("h3", "Why this needs attention"));
    for (const line of c.trigger.lines.slice(0, 5)) trigger.append(el("p", line));
    trigger.append(el("p", c.trigger.question, "quality"));
    put("Why this needs attention", trigger);
  }
  if (who?.owners.length || who && area) out.append(ownersFold(who, opened.has(OWNERS_TITLE)));
  if (c.basins?.length) put("Rain over the watershed", basinSection(c.basins));
  if (c.ranges?.length) put("How high the model runs go", rangeSection(c.ranges));
  if (c.memberIds?.length) {
    const picker = el("select") as HTMLSelectElement;
    picker.setAttribute("aria-label", "Choose a road verification record");
    picker.append(new Option("Choose a road record to inspect", ""));
    const members = new Map(feeds.reference.map(r => [r.id, r]));
    for (const id of c.memberIds) {
      const member = members.get(id);
      if (member) picker.append(new Option(`${member.name} · ${date(member.time)} · ${member.features.length ? "mapped" : "location unavailable"}`, id));
    }
    picker.onchange = () => { if (picker.value) select(picker.value); };
    out.append(picker);
  }
  const next = el("section", undefined, "next-step");
  next.append(el("h3", "Next review"), el("p", c.nextAction));
  const actions = el("div", undefined, "actions");
  actions.append(
    button(
      c.id.startsWith("private-pio:") ? "Review PIO outreach" : "Assign verification",
      () => {
        if (c.id.startsWith("private-pio:")) { privateView.openPio(); return; }
        navigate("work");
        privateView.focusAssignment?.(c);
        notify(
          privateController.state.incident
            ? `Assign a follow-up for ${c.name}.`
            : "Choose your incident in Work before saving this follow-up.",
        );
      },
      "primary",
    ),
    button("Add to briefing", () => {
      try {
        const capture = privateController.capture({
          ...model.snapshotConcern(c),
          rendering: {
            camera: state.value.camera,
            weather: weather.snapshot.mode,
            window: weather.snapshot.window,
          },
          revision: c.revision,
        });
        notify("Evidence captured in the private briefing draft.", capture.id);
      } catch (e: any) {
        notify(e.message);
        navigate("briefing");
      }
    }),
  );
  next.append(actions);
  if (!glance && !c.cityIds) out.append(next);
  const snowSections: Node[] = [];
  if (c.watershed && weather.snowSummaryFor(c.watershed)) {
    const snow = el("section", undefined, "next-step");
    snow.append(el("h3", "Rain–snow transition"), el("p", weather.snowSummaryFor(c.watershed)));
    if (glance) snowSections.push(snow); else out.append(snow);
  }
  if (c.kind === "alert") {
    if (!alert) {
      out.append(el("p", `${c.timeLabel} ${date(c.time)}`));
      for (const l of c.links) out.append(link(l.label, l.url));
    }
    const tools = el("div", undefined, "actions");
    tools.append(button("Open focused map", () => { pane("map"); focus.request(c.id); void ensureMap().then(updateMap); }),
      button("PIO outreach", () => privateView.openPio()));
    const mode = model.advisoryForecastMode(c);
    if (mode) tools.append(button(mode === "rain" ? "Rain forecast" : mode === "radar" ? "Recent radar" : mode === "snow-forecast" ? "Snow forecast" : mode === "clouds" ? "Fog and cloud forecast" : "Gust forecast", () => {
      weather.requestAutoplay(c.id);
      pane("map");
      syncAdvisoryWeather(true);
    }));
    if (alert) next.append(tools); else out.append(tools);
    const context = advisoryRoadContext?.id === c.id ? advisoryRoadContext : undefined;
    if (c.guidance?.corridors.length) {
      const roads = el("section", undefined, "nws-corridors");
      roads.append(el("h3", "Roads named by NWS"));
      roads.append(el("p", c.guidance.corridors.map(route => route.label).join(" · ")));
      if (!context || context.status === "loading") roads.append(el("p", "Finding county reference segments…", "when"));
      else if (context.status === "unassessed") roads.append(el("p", "This alert has no map outline yet, so these roads have not been checked against it.", "quality"));
      else if (context.status === "error") roads.append(el("p", "Road reference unavailable. Verify the cited corridors with Road Maintenance.", "quality"));
      else {
        if (context.matched.length) roads.append(el("p", "Dashed map lines · " + context.matched.join(" · "), "when"));
        if (context.unmatched.length) roads.append(el("p", "No overlapping county road reference returned · " + context.unmatched.join(" · "), "when"));
        if (context.failed.length || context.limited) roads.append(el("p", "Some reference segments could not be assessed. Corridor coverage is incomplete.", "quality"));
        roads.append(el("p", "Named-corridor reference. Check current closures and access.", "when"));
      }
      put("Roads named by NWS", roads);
    }
  }
  const summaries = [
    ...(c.trigger?.firstCharts || []).map(label => c.evidence.find(e => e.label === label)),
    c.evidence.find((e) => e.label.toLowerCase().includes("rain")),
    c.evidence.find((e) => /release/i.test(e.label)),
    c.evidence.find((e) => !/(rain|pool|release)/i.test(e.label)),
  ].filter(Boolean);
  const charts = [...new Set(summaries.length ? summaries : c.evidence.slice(0, 3))].slice(0, 3).map(chart);
  // The trend's own title is left out: this section's title already says it.
  put("Charts", ...(trend && glance ? [...trend.children].slice(1) : []), ...charts);
  const snowWater = c.evidence.find((e) => e.label.startsWith("Snow water above"));
  if (snowWater && !summaries.includes(snowWater)) {
    summaries.push(snowWater);
    const section = chart(snowWater);
    section.append(button("Show snow on map", () => { pane("map"); void weather.select("snow-pack"); }));
    if (glance) snowSections.push(section); else out.append(section);
  }
  if (glance) {
    put("Snow above the lake", ...snowSections);
    if (c.forecastReview) put("Forecast models", forecastSection(c.forecastReview));
    put("Next review", next);
  }
  const near = el("details", undefined, glance ? "nearby river-fold" : "nearby") as HTMLDetailsElement;
  near.dataset.fold = "Nearby concerns";
  near.append(
    el("summary", !alert && c.kind === "alert" ? model.advisoryProfile(c.name).label : "Nearby concerns"),
    el("p", c.kind === "alert" ? model.advisoryProfile(c.name).qualification : "Map proximity only. Connections and access are not established."),
  );
  near.open = glance ? opened.has("Nearby concerns") : (c.kind === "alert" || !!c.trigger?.relatedIds?.length);
  const related = nearby(c);
  for (const r of related.slice(0, c.kind === "alert" ? 5 : 8))
    near.append(button(r.name + " · " + r.change, () => select(r.id)));
  if (c.kind === "alert" && related.length > 5) {
    const more = el("details"); more.append(el("summary", `More mapped context · ${related.length - 5}`));
    for (const r of related.slice(5)) more.append(button(r.name + " · " + r.change, () => select(r.id)));
    near.append(more);
  }
  if (c.kind === "alert" && related.length === 24) near.append(el("p", "Showing up to 24 matching records. Inspect a local place for more detail."));
  if (!nearby(c).length)
    near.append(
      el(
        "p",
        "No matching context returned from the loaded sources. This is not an all-clear. County facility and pump coverage requires authorized access.",
      ),
    );
  out.append(near);
  const details = el("details", undefined, glance ? "river-fold" : undefined) as HTMLDetailsElement;
  details.dataset.fold = "Sources and limits"; details.open = !!glance && opened.has("Sources and limits");
  details.append(el("summary", alert ? "Sources and limits" : "Sources, limits & other observations"));
  if (city) details.append(...cityPanel.sources(c));
  for (const d of c.details.filter(Boolean)) details.append(el("p", d));
  for (const e of c.evidence.filter((e) => !summaries.includes(e)))
    details.append(chart(e));
  for (const l of c.links) details.append(link(l.label, l.url));
  for (const e of c.evidence)
    if (e.source && /^https?:\/\//.test(e.source))
      details.append(link(e.label + " source", e.source));
  out.append(details);
}
function renderCoverage() {
  const target = $("coverage-list");
  target.replaceChildren();
  for (const [name, t] of Object.entries(feeds.checked))
    target.append(el("p", `${name} · checked ${date(t)}`));
  for (const [name, error] of Object.entries(feeds.errors))
    target.append(el("p", `${name}: ${error}`, "quality"));
  const sourceReview = feeds.reference.filter(c => c.sourceReview);
  if (sourceReview.length) {
    const review = el("details");
    review.append(el("summary", `${sourceReview.length} road source test entries · owner review`));
    for (const c of sourceReview) review.append(button(`${c.name} · ${date(c.time)}`, () => select(c.id)));
    target.append(review);
  }
  target.append(
    el(
      "p",
      "Private facilities and drainage are not assessed until authorized data is loaded.",
    ),
  );
  $("coverage-title").textContent = Object.keys(feeds.errors).length
    ? `Coverage · ${Object.keys(feeds.errors).length} checks need review`
    : "Coverage & sources";
  renderNwsBadge();
  publicMap.check();
  const warnings = feeds.concerns.filter((c) => c.kind === "alert"),
    due = privateTasks().filter(
      (c) => c.quality === "Overdue" || c.quality === "Conflicting versions" || c.id.startsWith("private-pio:"),
    );
  const storm = stormTools.stormAhead(warnings), outlook = stormBrief.outlook, floodAhead = !storm && stormTools.floodNotable(outlook);
  dayCards.draw();
  weatherAnswers.storm({ end: storm?.end ?? null, wind: storm?.wind ?? null });
  const changedEstimates = feeds.concerns.filter(c => c.utilityUpdate?.estimateChange);
  // Until the alert check ends, one way or the other, the header says "checking" and a missing smaller source can wait.
  const checking = !feeds.checked["NWS alerts"] && !feeds.errors["NWS alerts"], failed = !checking && Object.keys(feeds.errors).length > 0;
  const important = $("important");
  important.replaceChildren();
  important.hidden =
    !warnings.length && !floodAhead && !due.length && !changedEstimates.length && !failed && !changes.length;
  important.toggleAttribute("data-storm", !!storm || floodAhead);
  // The whole list is behind the alert count in the header; here, only what is coming and when.
  if (storm || floodAhead) {
    const risk = scarTools?.officialRisk(feeds.burnRain?.briefing) ?? null, amounts = alertList.amountsLine(warnings);
    const actions = el("div", undefined, "important-actions");
    actions.append(button("Key messages", () => stormBrief.open()), button("Say it", sayCounty, "say-county"), button("Print map", printMap, "say-county"));
    const flood = stormTools.floodPeak(outlook), words = el("strong", storm ? storm.title : "Flash flood risk ahead");
    // Without an alert, the days the flash flood outlook marks are the storm.
    const days = outlook?.days ?? [], span = storm ?? { start: Math.min(...days.map(d => d.start)), end: Math.max(...days.map(d => d.end)) };
    const peak = stormPeaks.stormPeak(dayCards.places, { start: span.start, end: span.end, kinds: stormPeaks.peakKinds(storm?.names ?? [], stormTools.floodNotable(outlook)) });
    stormBrief.peak(peak.detail);
    countyLines = { peak: peak.line, flood, until: storm?.when ?? "" };
    // An outage is never read as "no alert", nor a check still under way as an outage.
    const none = feeds.errors["NWS alerts"] ? "Storm alerts could not be checked" : checking ? "Checking storm alerts" : "No storm watch or warning yet";
    words.title = storm ? storm.names.join(", ") : none;
    important.append(words, el("span", storm ? storm.when : none), ...(risk ? [Object.assign(el("small", risk.line, "official"), { title: risk.detail })] : []), ...(amounts ? [el("small", amounts, "official amounts")] : []), ...[peak.line, flood].filter(Boolean).map(line => el("small", line)),
      actions);
  } else if (warnings.length) {
    const first = alertList.rankAlerts(warnings)[0], more = new Set(warnings.map((c: Concern) => c.name)).size - 1;
    important.append(el("strong", first.name), el("span", alertList.alertWhen(first) + (more ? ` · ${more} more` : "")),
      button("Review", () => select(first.id)));
  }
  else if (due.length)
    important.append(
      el(
        "span",
        `${due.length} follow-up${due.length === 1 ? "" : "s"} need review for the selected incident`,
      ),
      button(due.every((c) => c.id.startsWith("private-pio:")) ? "PIO outreach" : "Work", () => {
        if (due.every((c) => c.id.startsWith("private-pio:"))) privateView.openPio();
        else navigate("work");
      }),
    );
  else if (failed)
    important.append(
      el(
        "span",
        "Some conditions could not be checked. Review coverage before relying on this picture.",
      ),
      button("Coverage", () => {
        navigate("watch");
        openAttention();
        document.querySelector(".coverage")!.setAttribute('expanded','');
        document
          .querySelector(".coverage")
          ?.scrollIntoView({ block: "nearest" });
      }),
    );
  if (changedEstimates.length) important.append(button(
    `${changedEstimates.length} restoration estimate${changedEstimates.length === 1 ? "" : "s"} to review`,
    () => select(changedEstimates[0].id),
  ));
  if (changes.length) important.append(changeBar());
  phone?.news(changes.length > 0);
}
function renderIncident() {
  const s = privateController.state;
  const incident = currentRecord(s.records.incidents);
  $("incident-context").textContent =
    "Exercise · " + (incident?.payload.name || "No incident selected");
  $("activation-context").textContent = incident?.payload.level
    ? `Recorded ${incident.payload.level}`
    : "Activation unconfirmed";
  const p = s.records.periods.find((r: any) => r.id === s.period);
  $("period-context").textContent = p?.payload.label || "Exercise records only";
  // With no incident chosen the strip says nothing the header does not, so the map gets its height.
  $("incident-strip").hidden = state.value.view === "watch" && !incident;
}
function updateMap() {
  if (!map) return;
  const c = current();
  const citedRoads = advisoryRoadContext?.id === c?.id && advisoryRoadContext?.revision === c?.revision
    ? advisoryRoadContext?.features || [] : [];
  const floodGauges: any[] = c?.kind === "alert" && model.advisoryProfile(c.name).type === "water"
    ? model.advisoryGauges(c, feeds.features) : [];
  let features: any[] = areaTools ? areaTools.countyFeatures(feeds.features) : feeds.features;
  const triggerFeatures = c ? [...(c.trigger?.features || []),
    ...(c.trigger?.relatedIds?.length ? nearby(c).flatMap(r => r.features) : [])] : [];
  if (c) {
    const b = model.geometryBounds(c.features);
    features = [
      ...c.features,
      ...citedRoads,
      ...triggerFeatures,
      ...floodGauges,
      ...nearby(c).flatMap((r) => r.features).filter(f => c.kind !== "alert" || model.advisoryMatches(c, f)),
      ...feeds.features.filter((f) => {
        if (c.kind === "alert" && model.advisoryProfile(c.name).type !== "water") return false;
        if (c.kind === "alert") return model.advisoryMatches(c, f);
        const p = f.geometry.coordinates;
        return (
          b &&
          p[0] >= b[0] - 0.2 &&
          p[0] <= b[2] + 0.2 &&
          p[1] >= b[1] - 0.2 &&
          p[1] <= b[3] + 0.2
        );
      }),
    ];
  }
  features = [...stateRoadView.features(), ...reportView.features(c?.id ?? null), ...features];
  const featureKey = (f: any) => JSON.stringify([f.id, f.properties?.id, f.geometry]);
  features = [...new Map(features.map((f) => [featureKey(f), f])).values()];
  // Mark the selected place so a renderer can emphasise it (MapLibre ignores the property).
  const selectedKeys = new Set((c?.features || []).map(featureKey));
  features = features.map((f) => selectedKeys.has(featureKey(f)) ? { ...f, properties: { ...f.properties, selected: true } } : f);
  map.set({ type: "FeatureCollection", features });
  // The key lists every reading, also those the county map leaves to Creeks and Rivers.
  const gauges = (c ? features : feeds.features).filter(f => f.properties?.gaugeDisplay);
  const burnFeatures = feeds.reference.find(r=>r.id === "burn-scars")?.features || [];
  $("gauge-key").hidden = !gauges.length && !feeds.counties?.length && !feeds.mapContext && !feeds.errors["Burn scars & city boundaries"];
  $("gauge-readings").replaceChildren(...gauges.map(f => {
    const d = f.properties.gaugeDisplay, row = el("details");
    row.append(el("summary", `${d.name} · ${d.mapLabel}`), el("p", d.readout));
    return row;
  }));
  if (!$("gauge-colors").childElementCount) {
    for (const [label,color] of [["Below published threshold","#68bea5"],["Action, or County alert level 1","#ffff00"],["Minor flood, or a higher County alert level","#ff9900"],["Moderate flood","#ff0000"],["Major flood","#cc33ff"],["No NWS flood stages published","#6cc3e6"],["Old or not reporting","#aab5bf"]]) {
      const item=el("span",undefined,"legend-band"),swatch=el("i",undefined,"legend-swatch");swatch.style.backgroundColor=color;
      item.append(swatch,document.createTextNode(label));$("gauge-colors").append(item);
    }
  }
  map.highlightTriggers(triggerFeatures);
  const areaPicture = areaTools?.areaLayer(areas, areaShapes, c?.id, changes.map(x => x.id));
  if (areaPicture) map.areas?.(areaPicture);
  const showBurns = c?.kind === "burn-scar" || burnContextPreference;
  $<HTMLInputElement>("show-burn-scars").checked = showBurns;
  $<HTMLInputElement>("show-burn-scars").disabled = c?.kind === "burn-scar";
  const burnFailed = !!feeds.errors["Burn scars & city boundaries"];
  const burnOld = feeds.mapContext && Date.now()-Date.parse(feeds.mapContext.generatedAt)>48*3600000;
  $("burn-context-status").hidden = !showBurns || (!feeds.mapContext && !burnFailed);
  $("burn-context-label").textContent = burnFailed || burnOld ? "Burn reference · check Coverage"
    : !burnFeatures.length ? "No burn areas returned · coverage unassessed" : "Burn areas · reference";
  const selectedBurns = new Set(c?.features.filter(f=>f.properties?.kind === "burn-scar").map(f=>f.properties.id));
  renderFloodZoneKey();
  renderPowerNetworkNote();
  const satellite = satellitePreference ? satelliteWater : null;
  const millCreek = millCreekPreference ? millCreekPicture : null;
  renderMillCreekKey();
  map.context({key:[feeds.mapContext?.generatedAt,showBurns,c?.id,floodZonePreference,floodZones?.checked,satellite?.passes,millCreek?.caption,powerNetworkPreference,powerNetwork?.generatedAt,powerLinesVersion].join("|"),counties:feeds.counties,
    floodZones:floodZonePreference?floodZones:null,
    satelliteWater:satellite,
    floodAreas:millCreek,
    powerNetwork:powerNetworkPreference&&powerNetwork?(powerLineCollection()):null,
    cities:feeds.mapContext?.cities,
    burnScars:showBurns?{type:"FeatureCollection",features:burnFeatures.filter(f=>!selectedBurns.has(f.properties.id))}:null});
  $("context-note").textContent = feeds.mapContext ? `Recent mapped fires 2024–26 · reference checked ${date(Date.parse(feeds.mapContext.generatedAt))}. Coverage is incomplete. City boundaries: Census Jan. 1, 2026 reference.`
    : "Burn-scar and city references have not loaded. County outlines remain available when returned.";
  const basin = c?.watershed
    ? feeds.watersheds?.features.find(
        (f: any) => f.properties.reservoir === c.watershed,
      )
    : null;
  map.watershed(basin);
  $("map-panel").classList.toggle("placed", !!c);
  $("map-caption").hidden = !c && !millCreek && !satellite;
  const shownArea = c && areaFor(c);
  $("map-place").textContent = (shownArea?.caption && shownArea.name) || c?.name || "Fresno County & upstream watersheds";
  // A phone has room for one short line here; Details has the whole note.
  $("map-scope").textContent = shownArea?.caption || (c?.kind === "alert" && c.mapGap && c.features.length ? "Whole forecast zones. The alert may cover only part." : c?.mapGap) || (weatherAsked && c?.kind === "alert"
    ? "Outlined while weather is shown"
    : triggerFeatures.length
    ? c?.kind === "care" ? "Highlighted records prompted review · proximity only" : "Highlighted points prompted review"
    : c?.kind === "alert"
    ? model.advisoryProfile(c.name).type === "water"
      ? (floodGauges.length ? "Gauge dots · observations near the alert" : "No nearby gauge locations returned")
      : citedRoads.length ? "Dashed corridors named by NWS · verify current access"
      : `${model.advisoryProfile(c.name).label} · mapped overlap, not confirmed impacts`
    : c
    ? [c.change, "nearby records shown"].filter(Boolean).join(" · ")
    : millCreek ? millCreek.caption
    : satellite ? satellite.caption
    : "Reference terrain · major waterways");
  if (focusId !== null && c?.id === focusId) drawFocus(c);
  else if (focus.pending && c) {
    const loadingWatershed = feeds.watershedPending === true;
    const b = focus.resolve(c, {triggers:[...triggerFeatures, ...(areaPicture?.outlines.filter(f => f.properties.id === c.id) ?? [])], gauges:floodGauges, watershed:basin}, loadingWatershed);
    if (b) map.focus(b, true, { top: 75, bottom: 45, left: 45, right: 45 });
    else if (b === null && c.mapGap) map.focus([-120.94, 35.89, -118.34, 37.61], false);
  }
}
// A phone on a weak signal often drops the first requests, so a map that did not start is asked for again.
const MAP_RETRY = [3000, 15000];
let mapTries = 0, mapRetry: number | undefined;
async function retryMap() {
  clearTimeout(mapRetry);
  if (map || mapLoading) return;
  $("map-failure").replaceChildren(el("span", "Loading the map."));
  $("command-map").replaceChildren();
  await ensureMap();
  // The weather that was asked for gave up when there was no map to draw on.
  const mode = weather.snapshot.mode;
  if (map && mode !== "off") void weather.select(mode);
}
async function ensureMap() {
  if (map) return;
  if (mapLoading) return mapLoading;
  mapLoading = (async () => {
    try {
      const { createWatchTerrain } = await moduleAt(MODULE[rendererChoice.id]);
      const options: Parameters<typeof createWatchTerrain>[0] = {
        container: $("command-map"),
        onInspect: value=>inspector.reading(value),
        onSelect: (p) => {
          if (!p.id) return;
          // A lake opens the record of the river below it, so its panel keeps the lake's name: what was tapped is what opens.
          openedAs = p.lake && typeof p.name === "string" ? { id: p.id, name: p.name } : null;
          if (p.kind === "power-line" && powerNetwork) {
            const network = powerNetwork;
            void referenceTools.then(tools => {
              const line = tools.networkLineConcern(network, p.id) as Concern | null;
              if (!line) return;
              referenceResults.set(line.id, line);
              select(line.id);
            });
            return;
          }
          if (
            [...feeds.reference, ...authorizedSites].some((c) => c.id === p.id)
          )
            select(p.id);
          else {
            const c = feeds.reference.find((c) =>
              c.features.some((f) => f.properties?.id === p.id),
            );
            if (c) select(c.id);
          }
        },
        onCamera: (camera) => {
          // Zoomed back in by hand, or taken to a place: the wide view is over, so the button opens it afresh next time.
          if (camera.zoom < 5) wideReached = true;
          else if (wideReturn && wideReached && camera.zoom > 6.2) { wideReturn = null; showWide(false); }
          state.patch({ camera: wideReturn ?? camera }); // a reload opens at the working view, not out over the ocean
          weather.viewportChanged();},
        // The map keeps working through these; the layer that asked already says so in its own strip.
        onError: (error: unknown) => console.warn("Map layer error", error),
        onNotice: (notice: { text: string } | null) => mapNotice(notice?.text ?? fallbackNote(rendererChoice.reason)),
      };
      try {
        map = await createWatchTerrain(options);
      } catch (error) {
        // The 3D scene could not start (no GPU, context refused, driver error): show the standard map and say so.
        if (rendererChoice.id !== "three") throw error;
        console.warn("3D map failed to start; using the standard map", error);
        $("command-map").replaceChildren();
        rendererChoice.id = "maplibre"; rendererChoice.reason = "failed";
        renderRendererToggle();
        map = await (await moduleAt(MODULE.maplibre)).createWatchTerrain(options);
      }
      // On an upright phone the map runs under the bar and the panel, so what is framed goes in the clear part between them.
      if (rendererChoice.id !== "three") {
        const whole = map, frame = whole.focus;
        whole.focus = (bounds, animate, padding, how) => phone?.on && typeof padding !== "object"
          ? frame(bounds, animate, phone.room(padding), { flat: true }) : frame(bounds, animate, padding, how);
      }
      clearTimeout(mapRetry);
      $("map-failure").hidden = true;
      showTilt();
      const note = fallbackNote(rendererChoice.reason);
      if (note) mapNotice(note);
      const attribution = $("command-map").querySelector<HTMLDetailsElement>(
        ".maplibregl-ctrl-attrib",
      );
      if (attribution) {
        attribution.open = false;
        attribution.classList.remove("maplibregl-compact-show");
      }
      if (state.value.camera) map.restore(state.value.camera); else goHome();
      // Observers run in the order they were added, so the map has already taken its new size here.
      new ResizeObserver(keepHome).observe($("command-map"));
      updateMap();
    } catch (e: any) {
      console.warn("Map failed to start", e);
      const again = mapTries < MAP_RETRY.length;
      $("map-failure").hidden = false;
      $("map-failure").replaceChildren(
        el("span", again ? "The map did not load. Trying again." : "Map unavailable. Use Attention and Details to inspect conditions and continue working."),
        button("Try the map again", () => { mapTries = 0; void retryMap(); }),
      );
      clearTimeout(mapRetry);
      if (again) mapRetry = window.setTimeout(() => void retryMap(), MAP_RETRY[mapTries++]);
    } finally {
      mapLoading = undefined;
    }
  })();
  return mapLoading;
}
function fitMap() {
  if (current()) {
    focus.request(current()?.id);
    updateMap();
  } else goHome();
}
$("map-fit").onclick = fitMap;
/** The whole county, whatever the screen. The 3D scene keeps its own working view. */
const HOME: Bounds = [-120.92, 35.9, -118.36, 37.59];
function goHome() {
  if (rendererChoice.id === "three") map?.restore({ center: [-119.65, 36.85], zoom: 7.7, pitch: 30, bearing: 0 });
  else {
    map?.focus(HOME, false, 20);
    homeView = state.value.camera;
  }
}
/** The view the whole-county framing gave, so a map that changes height can be framed again unless the person has moved it. */
let homeView: { center: number[]; zoom: number; pitch: number; bearing: number } | null = null;
function keepHome() {
  const view = state.value.camera;
  if (!map || !view || !homeView || wideReturn || current() || rendererChoice.id === "three" || !$("command-map").clientHeight) return;
  if (view.pitch === homeView.pitch && Math.abs(view.zoom - homeView.zoom) < .001 && view.center.every((n: number, i: number) => Math.abs(n - homeView!.center[i]) < .001)) goHome();
}
/** A small line at the foot of the map, clear of the numbers and tools. Once dismissed, the same message stays away. */
let dismissedNotice = "";
function mapNotice(text?: string | null) {
  $("map-notice").hidden = !text || text === dismissedNotice;
  if (text) $("map-notice").querySelector("span")!.textContent = text;
}
$("map-notice").querySelector("button")!.onclick = () => {
  dismissedNotice = $("map-notice").querySelector("span")!.textContent ?? "";
  $("map-notice").hidden = true;
};
/** Wide view: out to the Pacific and the Midwest while weather is shown, and back to exactly where the person was. */
function setWide(on: boolean) {
  if (on === !!wideReturn || !map) return;
  if (on) {
    wideReturn = state.value.camera ?? { center: [-119.65, 36.75], zoom: 7.7, pitch: 0, bearing: 0 };
    wideReached = false;
    focus.cancel();
    void moduleAt("gfs-wide").then(m => { if (wideReturn) map?.focus([...m.WIDE_VIEW] as Bounds, true, 8); });
  } else { map.restore(wideReturn!, true); wideReturn = null; }
  showWide(on);
}
/** The way back takes the caption's place while the map shows half the continent, and the tool that got here steps aside. */
function showWide(on: boolean) {
  const focused = document.activeElement?.id === "map-wide";
  $("map-panel").classList.toggle("wide", on);
  $("map-back").hidden = !on;
  if (on && focused) $("map-back").focus();
}
$("map-wide").onclick = () => setWide(!wideReturn);
$("map-back").onclick = () => { setWide(false); $("map-wide").focus(); };
/** The standard map opens flat, like a paper map; tilting shows the terrain. The 3D scene opens tilted. */
let tilted = rendererChoice.id === "three";
function showTilt() {
  if (rendererChoice.id !== "three" && !tilted) map?.overhead(true);
  $("map-tilt").setAttribute("aria-pressed", String(tilted));
  $("map-tilt").toggleAttribute("active", tilted);
}
$("map-tilt").onclick = () => {
  focus.cancel();
  tilted = !tilted;
  map?.overhead(!tilted);
  showTilt();
};
// three.js OrbitControls currently accepts arrows on window; standard-map control clicks also include keyboard activation.
const unbindFocusInput = bindFocusInput({map:$("command-map"),window,cancel:()=>focus.cancel(),globalArrows:()=>rendererChoice.id==='three'});
async function initializeAuth() {
  if (auth) return;
  if (authLoading) return authLoading;
  authLoading = (async () => {
    try {
      const [{ setupAuth }, { loadCoreSdk }] = await Promise.all([
        moduleAt("auth"),
        moduleAt("sdk"),
      ]);
      auth = await setupAuth(
        config.CONFIG.arcgis,
        false,
        (s: any) => {
          if (!s) clearPrivateContext();
          assets.connect(s);
          // Signing in or out changes which shared agency layers can be read.
          if (!!s !== !!authSession) queueMicrotask(() => refreshFeeds());
          authSession = s;
          if (pumpReadinessEnabled) readinessController?.setSession(s);
          if (s)
            void privateController
              .connect(s)
              .catch((e: any) => notify(e.message));
          else {
            privateController.disconnect();
            lastEvidence = "";
            renderEvidence();
            updateMap();
          }
        },
        { loadSdk: loadCoreSdk },
      );
    } catch {
      notify(
        "County sign-in could not load. Public evidence remains available.",
      );
    } finally {
      authLoading = undefined;
    }
  })();
  return authLoading;
}
$("sign-in").addEventListener(
  "click",
  async () => {
    if (auth) return;
    $("identity-status").textContent = "Loading county sign-in…";
    await initializeAuth();
    if (auth && !(await auth.check())) $("sign-in").click();
  },
  { once: true },
);
function syncAdvisoryRoads() {
  const c = state.value.view === "watch" ? current() : undefined;
  if (c?.id === advisoryRoadContext?.id && c?.revision === advisoryRoadContext?.revision) return;
  advisoryRoadRequest?.abort();
  advisoryRoadContext = undefined;
  if (c?.kind !== "alert" || !c.guidance?.corridors.length) return;
  const routes = c.guidance.corridors;
  const request = new AbortController();
  advisoryRoadRequest = request;
  const context = {id:c.id,revision:c.revision,status:"loading",features:[] as any[],matched:[] as string[],unmatched:[] as string[],failed:[] as string[],limited:false};
  advisoryRoadContext = context;
  renderEvidence();
  if (!c.features.length) {
    context.status = "unassessed";
    renderEvidence();
    return;
  }
  void referenceSearch.citedCorridors(routes, {signal:request.signal}).then((result: any) => {
    if (request.signal.aborted || advisoryRoadContext !== context) return;
    context.features = result.records.flatMap(({route,record}: any) => record.features
      .filter((feature: any) => model.advisoryMatches(c, feature))
      .map((feature: any) => ({...feature, id:`${c.id}:road:${record.id}`, properties:{
        id:c.id,kind:"nws-corridor",name:route.label,citation:route.label,color:"#9cdae1",
        readout:`${route.label} · named in this NWS alert\n${record.name}\nCounty reference prepared ${date(record.time)}\nVerify current road closures and access.`,
      }})));
    context.matched = [...new Set(context.features.map(feature => feature.properties.citation))] as string[];
    context.failed = result.incomplete.map((route: any) => route.label);
    context.unmatched = routes.map(route => route.label).filter(label => !context.matched.includes(label) && !context.failed.includes(label));
    context.limited = result.limited;
    context.status = "ready";
    renderEvidence(); updateMap();
  }).catch(() => {
    if (request.signal.aborted || advisoryRoadContext !== context) return;
    context.status = "error";
    renderEvidence(); updateMap();
  });
}
function syncAdvisoryWeather(reopen = false) {
  syncAdvisoryRoads();
  // In the focus view weather waits until its card is asked for it.
  if (focusId === null) weather.syncAdvisory(reopen);
}
$("explore-burn-scars").onclick = () => {
  if (feeds.reference.some(r=>r.id === "burn-scars")) {burnContextPreference=true;select("burn-scars");}
  else notify("Burn-scar references have not loaded. Check Coverage & sources.");
};
$<HTMLInputElement>("show-burn-scars").onchange = () => {burnContextPreference=$<HTMLInputElement>("show-burn-scars").checked;updateMap();};
$<HTMLInputElement>("show-flood-zones").onchange = () => setFloodZones($<HTMLInputElement>("show-flood-zones").checked);
$<HTMLInputElement>("show-power-network").onchange = () => setPowerNetwork($<HTMLInputElement>("show-power-network").checked);
$<HTMLInputElement>("pump-readiness-enabled").onchange = () => setPumpReadiness($<HTMLInputElement>("pump-readiness-enabled").checked);
renderPumpReadinessSetting();
$("explore-flood-zones").onclick = () => {
  setFloodZones(true);
  pane("map");
  void ensureMap().then(() => map?.focus([-120.92, 35.9, -118.36, 37.59], true));
};
$<HTMLInputElement>("show-satellite-water").onchange = () => setSatelliteWater($<HTMLInputElement>("show-satellite-water").checked);
$("satellite-water-pass").addEventListener("calciteSelectChange", () => {
  satelliteChoice = $<HTMLSelectElement>("satellite-water-pass").value;
  void loadSatellite(true);
});
$("explore-satellite-water").onclick = () => {
  setSatelliteWater(true);
  inspector.show("key");
  pane("map");
  void Promise.all([ensureMap(), satelliteTools]).then(([, tools]) => map?.focus(tools.SATELLITE_WATER_VIEW, true));
};
$<HTMLInputElement>("show-mill-creek").onchange = () => {
  setMillCreek($<HTMLInputElement>("show-mill-creek").checked);
  if (millCreekPreference) focusMillCreek();
};
$("mill-creek-size").addEventListener("calciteSelectChange", () => {
  millCreekSize = Number($<HTMLSelectElement>("mill-creek-size").value) || null;
  setMillCreek(true);
});
$("explore-mill-creek").onclick = () => {
  setMillCreek(true);
  inspector.show("key");
  pane("map");
  focusMillCreek();
};
$("explore-sandbags").onclick = () => {
  if (feeds.reference.some(r => r.id === "sandbags")) select("sandbags");
  else notify(feeds.errors["County sandbag sites"] ? "County sandbag sites could not be loaded. See Coverage." : "County sandbag sites are still loading.");
};
$("explore-cities").onclick = () => select("cities");
$("explore-calls").onclick = () => {
  if (feeds.reference.some(r => r.id === "calls")) select("calls");
  else notify(feeds.errors["Storm calls for service"] ? "Storm calls could not be loaded. See Coverage." : "Storm calls are still loading.");
};
$("explore-sensors").onclick = () => {
  if (feeds.reference.some(r => r.id === "creek-sensors")) select("creek-sensors");
  else notify(feeds.errors["County creek sensors"] ? "County creek sensors could not be loaded. See Coverage." : "County creek sensors are still loading.");
};
$("explore-waze").onclick = () => {
  if (feeds.reference.some(r => r.id === "waze")) select("waze");
  else notify(feeds.errors["Waze reports"] ? "Waze reports could not be loaded. See Coverage." : "Waze reports are still loading.");
};
/** The list of concerns is closed until asked for: the alert count opens it. */
function openAttention() {
  if (state.value.view !== "watch") navigate("watch");
  pane("attention");
  requestAnimationFrame(() => $("attention").focus());
}
document.querySelector<HTMLElement>(".skip")!.onclick = e => { e.preventDefault(); openAttention(); };
/** The official alert count, always in the header, county scope. */
function renderNwsBadge() {
  const b = model.nwsBadge(feeds.concerns, { checked: feeds.checked["NWS alerts"] ?? null, error: feeds.errors["NWS alerts"] ?? null }),
    badge = $("phone-nws");
  // "9 alerts" is enough next to the word it opens; a gap still names who could not be reached.
  // Otherwise the most serious alert is named, so the closed list says what is in it.
  if (b.tone === "gap" || !b.worst || b.text === "NWS · checking") badge.replaceChildren(b.tone === "gap" || b.text === "NWS · checking" ? b.text : b.text.replace("NWS · ", ""));
  else badge.replaceChildren(el("span", `${b.count} ${b.count === 1 ? "alert" : "alerts"}`), el("span", b.worst, "nws-worst"));
  badge.dataset.tone = b.tone;
  badge.setAttribute("aria-label", b.label);
  badge.title = b.label;
  // An upright phone names the worst alert in its own button, which opens it; the count beside it opens the list.
  const alerts = feeds.concerns.filter(c => c.kind === "alert"), worst = b.tone === "gap" ? undefined : alerts.find(c => c.name === b.worst), top = $("top-alert");
  top.hidden = !worst;
  if (worst) {
    const when = alertList.alertWhen(worst).replace(/^Now until/, "until");
    top.replaceChildren(el("b", worst.name), el("small", when));
    top.setAttribute("aria-label", `${worst.name}, ${when}. Open it on the map`);
    top.dataset.tone = b.tone;
    top.onclick = () => select(worst.id);
  }
  badge.onclick = () => {
    openAttention();
    if (b.tone === "gap") notify("NWS alerts could not be checked. See Coverage.");
  };
}
setInterval(() => { if (!document.hidden) renderNwsBadge(); }, 30000);
startClock($("eoc-clock"));
$("explore-fleet").onclick = () => {
  if (feeds.reference.some(r => r.id === "snow-fleet")) select("snow-fleet");
  else notify("The snow fleet is still loading.");
};
$("explore-questions").onclick = () => {
  if (feeds.reference.some(r => r.id === "planning-questions")) select("planning-questions");
  else notify(feeds.errors["Planning questions"] ? "Planning questions could not be loaded. See Coverage." : "Planning questions are still loading.");
};
$("explore-waterways").onclick = () => {
  if (feeds.reference.some(r => r.id === "waterway-connections")) select("waterway-connections");
  else notify(feeds.errors["Waterway connections"] ? "Waterway connections could not be loaded. See Coverage." : "Waterway connections are still loading.");
};
$("explore-forecast").onclick = () => {
  if (feeds.reference.some(r => r.id === "forecast-differences")) select("forecast-differences");
  else notify("River and forecast evidence is still loading.");
};
$("explore-dwr").onclick = () => {
  if (feeds.reference.some(r => r.id === "dwr-flood-fight")) select("dwr-flood-fight");
  else notify("DWR flood-fight supplies are still loading.");
};
$("explore-cameras").onclick = () => {
  if (feeds.reference.some(r => r.id === "cameras")) select("cameras");
  else notify("The camera list is still loading.");
};
function setFloodZones(on: boolean) {
  floodZonePreference = on;
  if (on && !floodZones && !floodZoneLoading) {
    floodZoneError = "";
    floodZoneLoading = referenceTools
      .then(r => r.loadFloodZones())
      .then(value => { floodZones = value; })
      .catch((e: any) => { floodZoneError = e?.name === "TimeoutError" ? "FEMA flood zone request timed out" : e?.message || "FEMA flood zones unavailable"; })
      .finally(() => { floodZoneLoading = undefined; renderFloodZoneKey(); updateMap(); });
  }
  renderFloodZoneKey();
  updateMap();
}
function setSatelliteWater(on: boolean) {
  satellitePreference = on;
  if (on && !satelliteWater) void loadSatellite();
  renderSatelliteKey();
  updateMap();
}
/** The stretch is only about three miles long, so it can't be found from the county view. */
function focusMillCreek() {
  void Promise.all([ensureMap(), millCreekTools]).then(([, tools]) => map?.focus(tools.MILL_CREEK_VIEW, true));
}
function setMillCreek(on: boolean) {
  millCreekPreference = on;
  if (on && !millCreekAreas && !millCreekLoading) {
    millCreekError = "";
    millCreekLoading = millCreekTools
      .then(tools => tools.loadMillCreekFloodAreas())
      .then(value => { millCreekAreas = value; })
      .catch((e: any) => { millCreekError = e?.name === "TimeoutError" ? "Mill Creek flood areas timed out" : e?.message || "Mill Creek flood areas unavailable"; })
      .finally(() => { millCreekLoading = undefined; setMillCreek(millCreekPreference); });
  }
  void millCreekTools.then(tools => {
    millCreekPicture = millCreekAreas && tools.millCreekPicture(millCreekAreas, millCreekSize);
    updateMap();
    renderMillCreekKey();
  });
}
/** Load the chosen pass. The old picture is cleared first, so a time and a picture never belong to different passes. */
async function loadSatellite(move = false) {
  const request = ++satelliteRequest, choice = satelliteChoice;
  satelliteWater = null;
  satelliteNote = "Loading satellite water…";
  renderSatelliteKey();
  updateMap();
  try {
    const tools = await satelliteTools;
    if (!satelliteDays.length) satelliteDays = await tools.loadSatelliteReplay().catch(() => []);
    const day = satelliteDays.find(d => d.file === choice);
    const water: any = day ? await tools.loadSatelliteReplayDay(day) : await tools.loadSatelliteWater();
    if (request !== satelliteRequest) return;
    satelliteWater = water && { ...water, day, caption: tools.satelliteWaterCaption(water, !!day) };
    satelliteNote = water ? "" : "No recent satellite pass has been prepared yet. The 2023 dates still work.";
    if (move && satellitePreference) map?.focus(day ? tools.TULARE_LAKE_VIEW : tools.SATELLITE_WATER_VIEW, true);
  } catch (e: any) {
    if (request !== satelliteRequest) return;
    satelliteNote = e?.name === "TimeoutError" ? "Satellite water request timed out." : `${e?.message || "Satellite water unavailable"}.`;
  }
  renderSatelliteKey();
  updateMap();
}
function loadNetwork() {
  if (!powerNetwork && !powerNetworkLoading) {
    powerNetworkError = "";
    powerNetworkLoading = referenceTools
      .then(r => r.loadPowerNetwork())
      .then(value => { powerNetwork = value; })
      .catch((e: any) => { powerNetworkError = e?.name === "TimeoutError" ? "Utility network reference timed out" : e?.message || "Utility network reference unavailable"; })
      .finally(() => { powerNetworkLoading = undefined; renderPowerNetworkNote(); updateMap(); });
  }
  return powerNetworkLoading || Promise.resolve();
}
/** Lines split by published outage / PSPS areas (glow / dark), recomputed when the network or utility records change. */
function powerLineCollection() {
  // Keyed on the river bundle revision: utility records are rebuilt every minute for freshness, but only change with it.
  const revision = feeds.bundle?.dataId ?? null, power = feeds.power || null;
  if (!powerLinesFor || powerLinesFor[0] !== powerNetwork || powerLinesFor[1] !== revision) {
    powerLinesFor = [powerNetwork, revision];
    const network = powerNetwork;
    void moduleAt("power-line-glow").then(m => {
      if (powerNetwork !== network || (feeds.bundle?.dataId ?? null) !== revision) return;
      powerLinesVersion++;
      powerLines = m.powerLineStates({ collection: network.collection, rows: power?.rows || [], snapshot: network.snapshot });
      renderPowerNetworkNote(); updateMap();
    });
    return powerNetwork.collection;
  }
  return powerLines || powerNetwork.collection;
}
function powerNetworkProblems(problems: string[]) {
  if (!problems.length) return "";
  const reasons = new Set(problems.map(p => p.slice(p.indexOf(": ") + 2)));
  return reasons.size === 1 && problems.length === powerNetwork.snapshot.sources.length
    ? ` Every source is grey: ${[...reasons][0].toLowerCase()}.`
    : ` ${problems.join("; ")}.`;
}
function setPowerNetwork(on: boolean) {
  powerNetworkPreference = on;
  if (on) void loadNetwork();
  renderPowerNetworkNote();
  updateMap();
}
function renderPowerNetworkNote() {
  $<HTMLInputElement>("show-power-network").checked = powerNetworkPreference;
  const note = $("power-network-note");
  note.hidden = !powerNetworkPreference;
  if (!powerNetworkPreference) return;
  note.textContent = powerNetworkLoading ? "Loading the utility network reference…"
    : powerNetworkError ? `${powerNetworkError}. Check the utility's own maps.`
    : powerNetwork ? `${powerNetwork.collection.features.length.toLocaleString("en-US")} published lines, circuits and substations · snapshot ${date(Date.parse(powerNetwork.generatedAt))}. Violet: PG&E solid, SCE dashed; grey: source failed or overdue.${powerNetworkProblems(powerNetwork.problems)} ${powerLines?.counts ? ` On the 3D map, lines glow where no published outage covers them${powerLines.counts.off ? `; ${powerLines.counts.off} line section${powerLines.counts.off === 1 ? " is" : "s are"} dark inside a published outage or PSPS shutoff area` : ""}${powerLines.counts.watch ? `; ${powerLines.counts.watch} amber in a PSPS warning area` : ""}. That is the utility's published area, not live switching; heights are estimates.` : ""} Line weight is line type, not capacity or operating state.`
    : "";
}
function renderPumpReadinessSetting() {
  $<HTMLInputElement>("pump-readiness-enabled").checked = pumpReadinessEnabled;
  $("pump-readiness-setting-note").textContent = pumpReadinessEnabled
    ? "Pump details show owner backup confirmations and follow-up assignments, and the drainage review counts them."
    : "Off in this browser. Pump details and the drainage review leave out backup confirmations and follow-ups; saved records are kept.";
}
function setPumpReadiness(on: boolean) {
  pumpReadinessEnabled = on;
  try { localStorage.setItem(PUMP_READINESS_KEY, on ? "on" : "off"); } catch { /* Applies to this page only. */ }
  if (on) { if (readinessController) readinessController.setSession(authSession); else if (assets.pumps().length) void readiness(); }
  else {
    // Drop the private store and stop the minute refresh; the controller only polls with a session.
    readinessController?.setSession(null);
    pumpReadinessState = null;
    repaintReadiness = null;
  }
  renderPumpReadinessSetting();
  refreshDrainageQueue();
  if (privateSelection?.kind === "pump") { lastEvidence = ""; renderEvidence(); }
}
async function readiness() {
  if (!readinessController) {
    const { createPumpReadiness } = await moduleAt("pump-readiness-ui");
    readinessController ??= (createPumpReadiness as any)({ timeZone: "America/Los_Angeles",
      onData: (value: any) => { pumpReadinessState = value; repaintReadiness?.(); refreshDrainageQueue(); },
      onSaved: () => { lastEvidence = ""; renderEvidence(); } });
    if (authSession) readinessController.setSession(authSession);
  }
  return readinessController;
}
function scheduleDrainageRain(delay = 300000) {
  clearTimeout(drainageRainTimer);
  drainageRainTimer = setTimeout(async () => {
    if (!assets.pumps().length) return;
    if (!document.hidden) {
      try { drainageRain = await assets.readDrainageRain(); drainageRainError = ""; }
      catch (e: any) { drainageRainError = e?.message || "WPC rainfall unavailable"; drainageRain = drainageRain && { ...drainageRain, error: drainageRainError }; }
      refreshDrainageQueue();
    }
    scheduleDrainageRain();
  }, delay);
}
/** One private record ranking authorized pumps the way Classic's drainage review did. Rebuilt from in-memory state. */
function refreshDrainageQueue(render = true) {
  const pumps = assets.pumps();
  const previous = drainageReview;
  drainageReview = null;
  if (pumps.length) {
    void moduleAt("command-drainage").then(tools => {
      const q: any = tools.drainageQueue({ pumps, power: feeds.power || null, rain: drainageRain || (drainageRainError ? { error: drainageRainError } : null),
        readiness: pumpReadinessState, readinessOff: !pumpReadinessEnabled, inventoryChecked });
      const site = new Map(authorizedSites.map(c => [c.id, c]));
      drainageReview = { id: "drainage-review", kind: "drainage-review", name: "Drainage review · authorized pumps", private: true, group: 3, review: false,
        change: `${q.review} of ${q.rows.length} pumps have a review cue`, time: inventoryChecked, timeLabel: "Inventory retrieved",
        quality: q.gaps.length ? "Evidence incomplete · " + q.gaps.length + " gap" + (q.gaps.length === 1 ? "" : "s")
          : pumpReadinessEnabled ? "Utility, rainfall, readiness and assignments current" : "Utility and rainfall current · readiness checks off",
        nextAction: "Planning / Operations: confirm FMFCD pump operation, backup power and lead time before recommending prepositioning.",
        features: q.rows.filter((r: any) => r.review).flatMap((r: any) => (site.get(r.id)?.features || []).filter(f => !String(f.id).includes(":drain:"))),
        evidence: [], links: [],
        details: [...q.gaps, ...(q.cycle ? [`WPC 72 h rainfall ${date(q.cycle.start)} to ${date(q.cycle.end)}; the highest polygon label touching each pump, not basin average or onset.`] : []),
          ...q.rows.map((r: any) => `${r.name} · ${r.change}${r.maximum !== null ? ` · ${r.maximum.toFixed(2)} in` : ""} · ${r.readinessLabel}${r.tasks ? ` · ${r.tasks} follow-up${r.tasks === 1 ? "" : "s"}${r.overdue ? `, ${r.overdue} overdue` : ""}` : ""}${r.timing.length ? " · " + r.timing.join("; ") : ""}`)],
        memberIds: q.rows.filter((r: any) => r.review).map((r: any) => r.id) } as Concern;
      authorizedSites = [...authorizedSites.filter(c => c.id !== "drainage-review"), drainageReview];
      if (render) {
        renderList();
        // Only the queue record's own Details re-render; an open readiness form elsewhere is left alone.
        if (privateSelection?.id === "drainage-review") { privateSelection = drainageReview!; lastEvidence = ""; renderEvidence(); }
      }
    });
  } else if (previous) authorizedSites = authorizedSites.filter(c => c.id !== "drainage-review");
}
function readinessSection(c: Concern) {
  const section = el("section", undefined, "pump-readiness");
  section.append(el("h3", "Backup readiness and follow-ups"));
  const summary = el("div"), form = el("div");
  const record = assets.pumpRecord(c.id);
  const paint = async () => {
    summary.replaceChildren();
    if (!record) { summary.append(el("p", "This pump is no longer in the loaded inventory. Reload authorized sites.", "quality")); return; }
    if (!pumpReadinessState?.connected) { summary.append(el("p", pumpReadinessState?.error || "Checking private readiness and assignments…", "quality")); return; }
    const [controller, tools] = await Promise.all([readiness(), moduleAt("command-drainage")]);
    controller.renderSummary(summary, tools.pumpSummary(record, pumpReadinessState));
  };
  const actions = el("div", undefined, "actions");
  actions.append(
    button("Confirm readiness", async () => (await readiness()).open(form, record, () => !!assets.pumpRecord(c.id))),
    button("Assign follow-up", async () => (await readiness()).openTask(form, record, () => !!assets.pumpRecord(c.id))),
  );
  section.append(summary, actions, form,
    el("p", "Owner-reported backup, fuel and runtime, and pump assignments, in the private EOC exercise records. They do not confirm the pump runs.", "quality"));
  repaintReadiness = () => { if (section.isConnected) void paint(); };
  void readiness().then(paint);
  return section;
}
function drainageSection(c: Concern) {
  const section = el("section", undefined, "drainage-trace");
  section.append(el("h3", "Drainage connections"));
  section.append(el("p", "Candidate FMFCD pipes, inlets and outfalls that share mapped vertices with this pump, traced up and downstream along the publisher's drawn direction. Not verified hydraulic links, flow, capacity or operation.", "quality"));
  const radius = document.createElement("select");
  radius.setAttribute("aria-label", "Search distance around the pump");
  for (const m of [250, 500, 1000]) radius.append(new Option(`Within ${m.toLocaleString("en-US")} m`, String(m), m === 500, m === 500));
  const result = el("div");
  const saved = drainageTraces.get(c.id);
  if (saved) radius.value = String(saved.radius);
  const paint = async () => {
    const entry = drainageTraces.get(c.id);
    if (!entry) return;
    const tools = await moduleAt("command-drainage");
    const t = tools.drainageTrace(c.id, entry.record, entry.result, { start: entry.start });
    c.features = [...entry.base, ...t.features];
    result.replaceChildren(...t.lines.map((line: string) => el("p", line)));
    if (!t.traced) for (const s of t.starts) result.append(button(`Start from the pipe end ${s.meters.toFixed(1)} m away`, () => {
      entry.start = s.id; void paint();
    }));
    if (entry.start) result.append(button("Clear chosen start", () => { entry.start = null; void paint(); }));
    result.append(el("p", `FMFCD checked ${date(entry.result.checked)}. Cyan: upstream candidates · orange: downstream · violet: both or a loop · grey: direction unconfirmed.`, "when"));
    updateMap();
  };
  const run = button("Trace nearby FMFCD pipes", async () => {
    run.disabled = true;
    result.replaceChildren(el("p", "Reading FMFCD pipes, inlets and outfalls near this pump…", "when"));
    try {
      const r = await assets.readDrainage(c.id, { radius: Number(radius.value) });
      if (!r.result || privateSelection?.id !== c.id && state.value.selected !== c.id) return;
      const base = drainageTraces.get(c.id)?.base || c.features.filter(f => !String(f.id).includes(":drain:"));
      drainageTraces.set(c.id, { record: r.record, result: r.result, radius: Number(radius.value), start: null, base });
      await paint();
    } catch (e: any) {
      if (e?.name !== "AbortError") result.replaceChildren(el("p", `${e?.message || "FMFCD drainage layers unavailable"}.`, "quality"));
    } finally { run.disabled = false; }
  });
  section.append(radius, run, result);
  if (saved) void paint();
  return section;
}
/** Authorized pump or facility inside a published utility polygon. Exact containment only, as in Classic's pump power review. */
function sitePowerSection(c: Concern) {
  const section = el("section", undefined, "site-power");
  section.append(el("h3", "Utility power"));
  const at = c.features.find(f => f.geometry?.type === "Point")?.geometry.coordinates;
  const matches = at ? data.careUtilityAreas({ x: at[0], y: at[1] }, feeds.reference) : [];
  if (!at) section.append(el("p", "No point location; utility areas are not checked.", "quality"));
  else if (!matches.length) section.append(el("p", !feeds.bundle ? "Utility outage records have not loaded, so power is unassessed."
    : feeds.errors["River & reservoir evidence"] ? "The latest utility outage check failed; this uses the last returned records. Verify with the utility."
    : "Not inside any active published PG&E or SCE outage or PSPS area. Point-only utility records are not matched; this is not confirmation of power.", "quality"));
  for (const m of matches) {
    const row = el("p");
    row.append(button(m.name, () => select(m.id)), document.createTextNode(` · ${m.change}`));
    section.append(row);
  }
  if (matches.length) section.append(el("p", "Inside the utility's published area. The site's own service, backup power and fuel are unverified.", "quality"));
  return section;
}
function forecastSection(f: NonNullable<Concern["forecastReview"]>) {
  const section = el("section", undefined, "forecast-review");
  section.append(el("h3", "Forecast models"));
  section.append(el("p", f.review ? "NWS and the HRRR / GFS models differ here · planning review"
    : f.complete ? "No difference at display precision" : "Comparison coverage incomplete · differences unknown or partial"));
  for (const i of f.items) {
    section.append(el("p", `${i.label} · ${i.value}`));
    if (i.sources) section.append(el("p", i.sources, "when"));
    if (i.nws?.length && i.model?.length) section.append(el("p", `NWS peak starts ${i.nws.map(t => date(t)).join(" or ")} · ${i.source} ${i.model.map(t => date(t)).join(" or ")}`, "when"));
  }
  section.append(el("p", `${f.window ? `Window ${date(f.window.start)} to ${date(f.window.end)} · ` : ""}${f.checked ? `checked ${date(f.checked)}` : "not checked"}. Forecast samples at named points, not coverage across the reach.`, "quality"));
  return section;
}
let nearbyMiles = 2;
/** County sites near a selected published line or matched circuit (Classic's "Nearby county places"). Straight-line
 * distance to every published part; never an electrical connection, service territory or predicted outage. */
function nearbySection(geometries: any[]) {
  const section = el("section", undefined, "power-nearby");
  section.append(el("h3", "County sites near this line"));
  const picker = document.createElement("select");
  picker.setAttribute("aria-label", "Distance from the selected line");
  const body = el("div");
  const paint = async () => {
    const tools = await referenceTools;
    body.replaceChildren();
    const sites = authorizedSites.filter(s => s.private && (s.kind === "pump" || s.kind === "asset"));
    if (!sites.length) {
      body.append(el("p", authSession ? "Authorized pumps and county facilities have not loaded yet. Missing records are not zero sites."
        : "Sign in to list authorized FMFCD pumps and county facilities near this line. Missing records are not zero sites.", "quality"));
      return;
    }
    const found: any = tools.nearbySites(geometries, sites, { miles: nearbyMiles });
    const drainage = pumpReadinessEnabled && pumpReadinessState?.connected ? await moduleAt("command-drainage") : null;
    const groups: [string, string][] = [["pump", "FMFCD existing pumps"], ["asset", "County facilities"]];
    for (const [kind, title] of groups) {
      const g = found[kind];
      body.append(el("h4", g.loaded ? `${title} · ${g.total} within ${nearbyMiles} mi` : `${title} · not loaded`));
      if (g.loaded && !g.total) body.append(el("p", "None in the loaded inventory. Coverage may be incomplete.", "quality"));
      if (g.total > g.rows.length) body.append(el("p", `Nearest ${g.rows.length} shown. Narrow the distance to see the rest.`, "quality"));
      for (const r of g.rows) {
        const row = el("p");
        let note = "";
        if (kind === "pump") {
          const record = assets.pumpRecord(r.id);
          note = !pumpReadinessEnabled ? "Readiness checks off"
            : drainage && record ? (drainage.pumpSummary(record, pumpReadinessState) as any).readiness.label : "Readiness not loaded";
        } else note = r.concern.details?.find((d: string) => d.startsWith("Department")) || r.concern.change;
        row.append(button(`${r.name} · ${tools.mileLabel(r.distance)}`, () => select(r.id)), document.createTextNode(` · ${note}`));
        body.append(row);
      }
    }
    body.append(el("p", `Straight-line distance to every published part of the selected line${found.unknown ? `; ${found.unknown} record${found.unknown === 1 ? " has" : "s have"} no usable location` : ""}. Not a service territory, a confirmed electrical connection or a predicted outage.`, "quality"));
  };
  for (const miles of [0.5, 1, 2, 5]) {
    const o = document.createElement("option");
    o.value = String(miles); o.textContent = `${miles} mile${miles === 1 ? "" : "s"}`; o.selected = miles === nearbyMiles;
    picker.append(o);
  }
  picker.onchange = () => { nearbyMiles = Number(picker.value); void paint(); };
  const label = el("label", "Distance ");
  label.append(picker);
  section.append(label, body);
  void paint().catch(() => body.replaceChildren(el("p", "The nearby-site check failed; no relationship is shown.", "quality")));
  return section;
}
function powerSection(c: Concern) {
  const section = el("section", undefined, "power-review");
  section.append(el("h3", "Buildings and circuit"));
  const result = el("div");
  result.append(el("p", "Counts footprints inside the utility's published area and checks for an exact published circuit match. Neither confirms who has power.", "quality"));
  const run = button("Check buildings and circuit", async () => {
    run.disabled = true;
    result.replaceChildren(el("p", "Checking the building and circuit references…", "when"));
    try {
      await loadNetwork();
      const tools = await referenceTools;
      const review: any = await tools.powerAreaReview(c.powerRow, { network: powerNetwork });
      if (state.value.selected !== c.id) return;
      result.replaceChildren();
      const b = review.buildings;
      if (b) {
        result.append(el("p", `${b.count.toLocaleString("en-US")} building footprints overlap the published area · ${b.addressed.toLocaleString("en-US")} with a matched address · ${b.withHeight.toLocaleString("en-US")} with a height`));
        result.append(el("p", `${review.reason} Building reference ${b.release || "release unknown"} · ${b.scope || "whole area"}.`, "quality"));
        if (b.labels.length) {
          const list = el("details");
          list.append(el("summary", b.count > b.labels.length ? `First ${b.labels.length} footprints` : "Footprints"));
          const ul = el("ul");
          for (const label of b.labels) ul.append(el("li", label));
          list.append(ul);
          result.append(list);
        }
      } else result.append(el("p", review.reason, "quality"));
      const circuit = review.circuit;
      if (circuit?.state === "matched") {
        result.append(el("p", `Circuit ${circuit.value} (${circuit.sourceField}) · ${circuit.circuits.length} published segment${circuit.circuits.length === 1 ? "" : "s"}${circuit.substations.length ? ` · substation ${circuit.substations[0].name}` : ""}`));
        result.append(el("p", [circuit.reason, circuit.stationNote].filter(Boolean).join(" "), "quality"));
        result.append(nearbySection(circuit.circuits.map((f: any) => f.geometry)));
      } else if (circuit) result.append(el("p", `Circuit · ${circuit.reason}`, "quality"));
      else if (powerNetworkError) result.append(el("p", `Circuit · ${powerNetworkError}.`, "quality"));
    } catch (e: any) {
      result.replaceChildren(el("p", e?.code === "building-query-limit"
        ? "This area is too large to count buildings here. Use the utility's own outage map for the extent."
        : `${e?.message || "Building reference unavailable"}.`, "quality"));
    } finally { run.disabled = false; }
  });
  section.append(run, result);
  return section;
}
function renderFloodZoneKey() {
  $<HTMLInputElement>("show-flood-zones").checked = floodZonePreference;
  $("flood-zone-key").hidden = !floodZonePreference;
  if (!floodZonePreference) return;
  if (!$("flood-zone-colors").childElementCount) {
    for (const [label, color] of [["1% annual chance (special flood hazard area)", "#8f6fbe"], ["0.2% annual chance", "#dba64f"], ["Zone D · undetermined risk", "#aeb6bd"]]) {
      const item = el("span", undefined, "legend-band"), swatch = el("i", undefined, "legend-swatch");
      swatch.style.backgroundColor = color;
      item.append(swatch, document.createTextNode(label));
      $("flood-zone-colors").append(item);
    }
  }
  $("flood-zone-note").textContent = floodZoneLoading ? "Loading FEMA flood zones for Fresno County…"
    : floodZoneError ? `${floodZoneError}. Check the FEMA Map Service Center directly.`
    : floodZones ? `${floodZones.features.length.toLocaleString("en-US")} mapped zones${floodZones.limited ? " (first part only; coverage incomplete)" : ""} · loaded ${date(floodZones.checked)}. Effective FEMA maps via Esri Living Atlas, simplified for display. A planning reference, not a flood forecast or current extent; other zones are not shown.`
    : "";
}
function renderSatelliteKey() {
  $<HTMLInputElement>("show-satellite-water").checked = satellitePreference;
  $("satellite-water-key").hidden = !satellitePreference;
  if (!satellitePreference) return;
  void satelliteTools.then(tools => {
    const select = $<HTMLSelectElement>("satellite-water-pass");
    if (select.childElementCount !== satelliteDays.length + 1) {
      const option = (value: string, text: string) => {
        const item = el("calcite-option", text) as HTMLOptionElement;
        item.value = value;
        item.selected = value === satelliteChoice;
        return item;
      };
      select.replaceChildren(option("", "Latest pass"), ...satelliteDays.map(d => option(d.file,
        `Tulare Lake, ${new Date(d.date + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}`)));
    }
    if (!$("satellite-water-colors").childElementCount) {
      for (const { label, color } of Object.values(tools.SATELLITE_WATER_KINDS)) {
        const item = el("span", undefined, "legend-band"), swatch = el("i", undefined, "legend-swatch");
        swatch.style.backgroundColor = color;
        item.append(swatch, document.createTextNode(label));
        $("satellite-water-colors").append(item);
      }
    }
    const notes = satelliteWater ? tools.satelliteWaterNotes(satelliteWater, satelliteWater.day) : [satelliteNote];
    const text = notes.join("\n");
    if ($("satellite-water-notes").dataset.text === text) return;
    $("satellite-water-notes").dataset.text = text;
    $("satellite-water-notes").replaceChildren(...notes.map((note: string) => el("p", note)), link("Copernicus Global Flood Monitoring", tools.SATELLITE_WATER_SOURCE));
  });
}
function renderMillCreekKey() {
  $<HTMLInputElement>("show-mill-creek").checked = millCreekPreference;
  $("mill-creek-key").hidden = !millCreekPreference;
  if (!millCreekPreference) return;
  void millCreekTools.then(tools => {
    const select = $<HTMLSelectElement>("mill-creek-size"), picture = millCreekPicture;
    if (millCreekAreas && !select.childElementCount) {
      select.replaceChildren(...[null, ...millCreekAreas.sizes.map((s: any) => s.cfs)].map(cfs => {
        const item = el("calcite-option", cfs ? `${cfs.toLocaleString("en-US")} cfs` : "All sizes") as HTMLOptionElement;
        item.value = cfs ? String(cfs) : "all";
        item.selected = cfs === millCreekSize;
        return item;
      }));
    }
    const gauge = feeds.bundle?.input.entries.find((e: any) => e.id === tools.MILL_CREEK_GAUGE)?.gauge;
    const notes = millCreekAreas ? tools.millCreekNotes(millCreekAreas, millCreekSize, gauge)
      : [millCreekError ? `${millCreekError}.` : "Loading Mill Creek flood areas…"];
    const text = [picture?.caption, ...notes].join("\n");
    if ($("mill-creek-notes").dataset.text === text) return;
    $("mill-creek-notes").dataset.text = text;
    $("mill-creek-colors").replaceChildren(...(picture?.bands ?? []).map(({ label, color }: any) => {
      const item = el("span", undefined, "legend-band"), swatch = el("i", undefined, "legend-swatch");
      swatch.style.backgroundColor = color;
      item.append(swatch, document.createTextNode(label));
      return item;
    }));
    $("mill-creek-notes").replaceChildren(...notes.map((note: string) => el("p", note)), link("Mill Creek river forecast", tools.MILL_CREEK_FORECAST_URL));
  });
}
const collector = data.createCommandFeeds({
  baseUrl: root,
  snowFleet: new URLSearchParams(location.search).get("snowfleet") === "sample" ? "sample" : "live",
  getToken: async () => (authSession ? authSession.getToken() : null),
  onChange: (value: FeedState) => {
    const powerChanged = value.power !== feeds?.power;
    feeds = value;
    const outline = feeds.counties?.find((c: any) => c.properties.GEOID === "06019")?.geometry;
    if (outline) countyLoaded(outline);
    if (powerChanged && assets.pumps().length) refreshDrainageQueue();
    // About twenty sources report in one by one while the page loads, often several in the same frame. Draw once per
    // frame with the latest state instead of rebuilding the list, evidence and map for every source.
    if (feedFrame) return;
    feedFrame = requestAnimationFrame(() => {
      feedFrame = 0;
      weather.syncSources();
      void answerCreeks();
      void answerRivers();
      refreshAreas();
      refreshChanges();
      renderList();
      renderCoverage();
      renderEvidence();
      updateMap();
      syncAdvisoryWeather();
    });
  },
});
refreshFeeds = () => void collector.refresh();
$("refresh").onclick = () => void collector.refresh();
$("load-places").onclick = loadPlaces;
$("load-assets").onclick = () => {
  if (!privateController.state.username) {
    notify("Sign in with county AGOL to load authorized sites.");
    (document.querySelector(".account") as HTMLDetailsElement).open = true;
    return;
  }
  void assets.load(
    feeds.counties?.find((c: any) => c.properties.GEOID === "06019"),
  );
};
pane(state.value.mobile || "map");
route();
void collector.refresh();
void weatherAnswers.refresh();
void stormBrief.refresh();
void dayCards.refresh();
try {
  if (
    new URLSearchParams(location.search).has("code") ||
    localStorage.getItem("frog-county-signin") === "1"
  )
    void initializeAuth();
} catch {
  /* Storage can be disabled; sign-in remains explicit. */
}
window.addEventListener(
  "pagehide",
  () => {
    weather.destroy();
    weatherAnswers.destroy();
    unbindFocusInput();
    collector.destroy();
    privateView.destroy();
    privateController.destroy();
    assets.destroy();
    map?.destroy();
  },
  { once: true },
);
