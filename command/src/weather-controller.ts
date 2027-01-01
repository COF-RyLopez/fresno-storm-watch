import { UPRIGHT_PHONE } from "./phone-layout.ts";
import type { Concern, FeedState } from "./contracts.ts";
import type { ModuleLoader, Modules, TerrainMap, ForecastPlayback } from "./module-contracts.ts";
export type WeatherMode = "off" | "rain" | "creeks" | "rivers" | "gust" | "gust-now" | "radar" | "clouds" | "snow-now" | "snow-pack" | "snow-forecast" | "ground";
export type AdvisoryTiming = {start: number | null; end: number | null};
export const COMPACT_VIEW_QUERY='(max-width:700px), (max-height:520px)';
export const isWeatherMode = (value: string): value is WeatherMode =>
  ["off","rain","creeks","rivers","gust","gust-now","radar","clouds","snow-now","snow-pack","snow-forecast","ground"].includes(value);
interface WeatherDependencies {
  root: URL; moduleAt: ModuleLoader; model: Modules["command-model"];
  createForecastPlayback: Modules["command-weather-player"]["createForecastPlayback"];
  getMap(): TerrainMap | undefined; ensureMap(): Promise<void>;
  getState(): {view: string; mobile: string}; getSelection(): Concern | undefined;
  getTimeline(): FeedState["timeline"];
  updateMap(): void; renderEvidence(): void; pane(value: string): void;
  requestFit(): void; notify(message: string): void; date(value: unknown): string;
  onProductChange?(): void;
  /** Fresno County's outline, once the app has loaded it. */
  county?: Promise<any>;
  /** River records and gauge features now on hand, for the Creeks layer. */
  getCreeks?(): {concerns: Concern[]; gauges: any[]};
  /** Reservoir records, their metric settings and gauge features now on hand, for the Rivers layer. */
  getRivers?(): {reservoirs: any; settings: any; gauges: any[]};
  /** The layer now on the map, whoever opened it. */
  onMode?(mode: WeatherMode, asked: boolean): void;
  /** The forecast time now on the map, or null when the layer has none. */
  onFrame?(time: number | null): void;
  /** True while something else has the map to itself: the open layer waits, and comes back as it was. */
  covered?(): boolean;
}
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
/** On the strip every frame is within three days, so weekday and hour are unambiguous; Details keeps the full dates. */
const stripTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", hour: "numeric" });
const scanTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
/** "Fri 4 AM – 10 AM", "Thu 10 PM – Fri 4 AM". Intl's own range format adds day numbers when the weekday changes. */
export const stripRange = (start: number, end: number) => {
  const [a, b] = [stripTime.format(start), stripTime.format(end)].map(x => x.replace(",", ""));
  return `${a} – ${a.slice(0, 3) === b.slice(0, 3) && end - start < 24 * 3600000 ? b.slice(4) : b}`;
};
/** Playing on the flat map: milliseconds from one forecast time to the next, without stops. */
const PACE = { sixHours: 1300, hour: 700 };
const localForecastTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit", timeZoneName: "short",
});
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

/** Owns weather imports, requests, playback and visibility for one Command shell.
 * The map and operational scope remain owned by the shell. No browser persistence.
 */
export function createCommandWeather({root,moduleAt,model,createForecastPlayback,getMap,ensureMap,
  getState,getSelection,getTimeline,updateMap,renderEvidence,pane,requestFit,notify,date,onProductChange=()=>{},onMode=()=>{},onFrame=()=>{},covered=()=>false,getCreeks=()=>({concerns:[],gauges:[]}),getRivers=()=>({reservoirs:null,settings:null,gauges:[]}),county}: WeatherDependencies) {
  let destroyed = false, weatherEpoch = 0;
  let weatherMode: WeatherMode = "off";
  const weatherViews: Partial<Record<WeatherMode, ReturnType<Modules["watch-regional-radar-ui"]["installRegionalRadar"]>>> = {};
  let forecastPlayer: ForecastPlayback | undefined;
  let cloudView: ReturnType<Modules["watch-forecast-cloud-ui"]["installForecastClouds"]> | undefined;
  let resumeFrame: ((force?: boolean) => boolean) | null = null;
  let seekFrame: ((at: number) => boolean) | null = null;
  let forecastRequest: AbortController | undefined, snowRequest: AbortController | undefined;
  let advisoryRequest: AbortController | undefined;
  let gustTimer: ReturnType<typeof setTimeout> | undefined, snowTimer: ReturnType<typeof setTimeout> | undefined;
  let rainTimer: ReturnType<typeof setTimeout> | undefined;
  let rainDelivery: Awaited<ReturnType<Modules["command-rain"]["createCommandRainDelivery"]>> | undefined;
  let rainPreparation: AbortController | undefined;
  let syncCreeks: (() => void) | undefined;
  let syncRivers: (() => void) | undefined;
  let syncRainSources: (() => void) | undefined, drainRainRefresh: (() => boolean) | undefined;
  let snowDraw: (()=>void | Promise<boolean | undefined>) | null = null, gustDraw: (()=>void | Promise<boolean | undefined>) | null = null;
  /** False only when the newest snow picture could not be shown; one replaced or hidden meanwhile is not a failure. */
  let snowTurn = 0;
  const drawSnow = async () => { const turn = ++snowTurn, shown = await snowDraw?.(); return shown !== false || weatherSuspended || turn !== snowTurn; };
  /** Numbers at the nine named places, for the frame on screen. */
  let placePoints: any[] = [], places: Promise<any[]> | undefined;
  const loadPlaces = async () => (places ??= moduleAt("weather-answers").then(m => m.loadPlaces(AbortSignal.timeout(15000)))
    .catch(() => { places = undefined; return []; }));
  /** Continues rain and wind past the local forecast, from the Pacific to the Midwest; the local image alone when it cannot. */
  let wideWeather: Promise<ReturnType<Modules["gfs-wide"]["createWideWeather"]>> | undefined;
  const widen = async (kind: "rain" | "gust", image: any, valid = 0): Promise<any> => {
    try {
      const wide = await (wideWeather ??= moduleAt("gfs-wide").then(m => m.createWideWeather())), live = !!image.surface;
      return await (kind === "rain" ? wide.rain(image, live) : wide.gust(image, valid, live));
    }
    catch { wideWeather = undefined; return image; } // optional: the local forecast never waits on or fails with it
  };
  /** Adds what the flat map needs to glide between times; without it the map steps from picture to picture. */
  const withSurface = async (image: any, make: (fields: Modules["weather-field"]) => Promise<any>): Promise<any> => {
    if (!getMap()?.glides) return image;
    try { return {...image, surface: await make(await moduleAt("weather-field")),
      ...(image.wide?.blob ? {wide: {...image.wide, picture: await createImageBitmap(image.wide.blob)}} : {})}; }
    catch { return image; }
  };
  const WIDE_NOTE = "Away from California: NOAA GFS, a coarser model (about 15 miles)";
  const drawPlaces = (features: any[]) => {
    if (!features.length && !placePoints.length) return;
    placePoints = features;
    if (!weatherSuspended) getMap()?.gustPoints(features, {steady: !!forecastPlayer?.playing});
  };
  /** What the layer on the map says at a point, for the cursor. Set with each published time, so words match the time shown. */
  let reading: any = null, readingTurn = 0;
  const lightKey = (shown: {band?: number} | null) => $("weather-legend").querySelectorAll(".legend-band")
    .forEach((band, i) => band.classList.toggle("under-cursor", shown?.band === i));
  const putReading = () => getMap()?.weatherReading?.(weatherSuspended ? null : reading, lightKey);
  const readAs = (make: ((readers: Modules["weather-readout"]) => any) | null) => {
    const turn = ++readingTurn;
    if (!make) { reading = null; putReading(); return; }
    void moduleAt("weather-readout").then(make).catch(() => null).then(next => {
      if (destroyed || turn !== readingTurn) return;
      reading = next; putReading();
    });
  };
  let checkedAdvisory: string | undefined, advisoryWeatherId: string | undefined, advisoryPlaybackIntent: string | undefined;
  const snowSummaries = new Map<string,string>();
  let currentRainWindow: {layer: number; start: number; end: number; issue?: number} | null = null;
  let lastRain: Awaited<ReturnType<Modules["watch-watershed-data"]["loadWatershedRain"]>> | null = null;
  const phone = matchMedia(COMPACT_VIEW_QUERY);
  const visible = () => !document.hidden && getState().view === "watch" &&
    (!phone.matches || getState().mobile === "map") && !covered();
  let weatherSuspended = !visible();
  function syncAdvisoryWeather(reopen = false) {
    if (destroyed) return;
    const c = getState().view === "watch" ? getSelection() : undefined;
    const id = c && ["alert","burn-scar"].includes(c.kind) ? c.id : undefined;
    if (!reopen && id === checkedAdvisory) return;
    checkedAdvisory = id;
    advisoryRequest?.abort();
    if (advisoryWeatherId && advisoryWeatherId !== id) {
      advisoryWeatherId = undefined;
      pauseWeather();
    }
    if (!c || !id) return;
    const request = new AbortController(), epoch = weatherEpoch;
    const autoplay = advisoryPlaybackIntent === id;
    advisoryPlaybackIntent = undefined;
    advisoryRequest = request;
    let selectedEpoch = epoch;
    void (async () => {
      if (c.kind === "burn-scar") {
        if (matchMedia(COMPACT_VIEW_QUERY).matches) pane("map");
        advisoryWeatherId = id;
        const pending = chooseWeather("rain"); selectedEpoch = weatherEpoch; await pending;
        return;
      }
      const mode = model.advisoryForecastMode(c);
      let timing: AdvisoryTiming | null = c.alertTiming ?? { start: null, end: null };
      if (!mode) {
        const source = await moduleAt("command-snow");
        if (request.signal.aborted || epoch !== weatherEpoch) return;
        timing = source.snowAdvisoryCandidate(c) ? await source.loadSnowAdvisory(c, request.signal) : null;
      }
      if (request.signal.aborted || epoch !== weatherEpoch) return;
      if (!timing) {
        // Asked for by a tap: say why the weather on the map did not change.
        if (autoplay) notify(`Command has no weather layer for this ${c.name}.`);
        return;
      }
      if (matchMedia(COMPACT_VIEW_QUERY).matches && getState().mobile === "attention") pane("map");
      advisoryWeatherId = id;
      const pending = chooseWeather(mode || "snow-forecast", timing, autoplay);
      selectedEpoch = weatherEpoch; await pending;
    })().catch(() => {
      if (!destroyed && !request.signal.aborted && selectedEpoch === weatherEpoch && checkedAdvisory === id) {
        advisoryWeatherId = undefined;
        pauseWeather();
        notify("Forecast could not be opened. The official advisory remains available in Details.");
      }
    });
  }

  async function showSnow(mode: string, epoch: number, rainWindow: any, advisory?: AdvisoryTiming, autoplay = false, at?: number) {
    let shouldAutoplay = autoplay;
    const source = await moduleAt("command-snow");
    if (destroyed || epoch !== weatherEpoch) return;
    const info = $("weather-time"), items = $("weather-source"), controls = $("weather-controls");
    const request = new AbortController();
    snowRequest = request;
    const active = () => epoch === weatherEpoch && !request.signal.aborted;
    const update = async () => {
      try {
        if (mode === "snow-now") {
          items.replaceChildren(el("p", "Daily 1 km analysis from satellite and surface evidence. Unshaded areas may be snow-free or have missing coverage. The overlay fades at close zoom."), link("U.S. National Ice Center source", source.IMS));
          const snow = await source.loadSnowCover(request.signal);
          if (!active()) return;
          snowDraw = () => {
            if (!weatherSuspended && active()) return getMap()?.snowCover(snow);
          };
          // Say it is there once it is on the map, not once it has arrived.
          if (!await drawSnow()) throw Error("Snow cover could not be displayed");
          if (!active()) return;
          info.textContent = "Snow cover · source file " + date(snow.fileTime);
          colors([{ label: "Mapped snow", color: "#eef8ff" }]);
          readAs(r => r.keyReader(snow, [{ label: "Snow on the ground", color: "#eef8ff" }], { title: (label: string) => label, detail: `Satellite analysis · ${stripTime.format(snow.fileTime).replace(",", "")}`,
            clear: { title: "No snow mapped here", detail: "Snow-free, or no data" } }));
        } else {
          items.replaceChildren(el("p", "NWS six-hour new snowfall in inches. Point guidance is separate; missing coverage stays unknown."),
            link("NWS Hanford snowfall ranges and probabilities", source.HANFORD_WINTER));
          const [sites, grid] = await Promise.all([
            source.loadSnowForecast(request.signal), source.loadSnowGrid(request.signal).catch(() => null),
          ]);
          if (!active()) return;
          const step = 6 * 3600000, first = Math.floor(Date.now() / step) * step;
          const starts = Array.from({length:12},(_,i)=>first+i*step);
          const frames = starts.map(start=>({start,end:start+step,grid:grid?.frames.find((f: any)=>f.start===start)}))
            .filter(w=>(w.grid || sites.some((site: any)=>source.snowWindow(site,w.start,w.end).inches!==null)) &&
              (!advisory || model.advisoryForecastWindow([w],advisory)));
          const {createForecastTimeline}=await moduleAt("forecast-timeline");
          if(!active())return;
          const previous=controls.querySelector<HTMLInputElement>('input[type="range"]')?.dataset.forecastStart;
          const asked=at===undefined?undefined:frames.find(w=>w.end>at)?.start;
          const desired=previous ? Number(previous) : advisory ? frames[0]?.start : asked ?? rainWindow?.start ?? frames[0]?.start;
          const timeline=createForecastTimeline({frames,selectedStart:desired,format:(start:number,end:number)=>localForecastTime.formatRange(start,end)+" · 6 h"});
          const picker=timeline.input;
          const fit = button(advisory ? "Fit advisory" : "Fit snow",()=>{
            if (advisory) {requestFit();updateMap();}
            else if(grid?.coordinates){const c=grid.coordinates;getMap()?.focus([c[0][0],c[2][1],c[2][0],c[0][1]],true);}
            pane('map');
          });
          controls.replaceChildren(timeline.element);
          const showFit=advisory?getSelection()?.features.length:grid?.frames.length;
          $("weather-extra").replaceChildren(...(showFit?[fit]:[]));
          const player = await mountForecastPlayer({frames,picker,key:(w: any)=>String(frames.indexOf(w)),epoch,autoplay:shouldAutoplay,
            pace: PACE.sixHours,
            load: async (w: any,signal: AbortSignal) => {
              const image: any = w.grid ? await source.loadSnowGridImage(w.grid,grid!.coordinates,signal).catch(()=>null) : null;
              return image && withSurface(image, fields => fields.snowSurface(image.blob,grid!.legend));
            },
            render: (image: any,w: any,index:number,stage) => stage(options=>weatherSuspended?undefined:getMap()?.snowfall(image,options),()=>{
              timeline.setIndex(index);
              const timeLabel=stripRange(w.start,w.end), validLabel="Valid "+localForecastTime.formatRange(w.start,w.end);
              const points=sites.map((site: any)=>{
                const values=source.snowWindow(site,w.start,w.end);
                const depth=values.inches===null ? "Unavailable" : values.inches.toLocaleString("en-US",{maximumFractionDigits:1})+" in";
                const level=values.level ? [...new Set<number>(values.level)].map(n=>n.toLocaleString("en-US")).join("–")+" ft" : "unavailable";
                snowSummaries.set(site.basin,`${date(w.start)} to ${date(w.end)} · ${site.name} sample. Snow level ${level}. New snow: ${depth}. ${site.issued ? 'NWS grid updated '+date(site.issued) : 'NWS forecast unavailable.'}`);
                return {type:"Feature",geometry:{type:"Point",coordinates:site.coordinates},properties:{label:site.name+"\n"+depth+(values.inches===null ? "" : " new snow")}};
              });
              if(!weatherSuspended)getMap()?.snowPoints(points);
              if(image){
                info.textContent="New snow · "+timeLabel+(w.grid.snowCells===0 ? " · No accumulation in valid cells" : "");
                $("weather-issued").textContent=validLabel+" · NWS snowfall issued "+localForecastTime.format(w.grid.issued);
                colors([{label:"0",color:"#365f75"},...grid!.legend],"inches of new snow in 6 h","Clear outside grid or where data is missing",true);
                readAs(r=>r.snowReader(image,grid!.legend,timeLabel));
              } else {
                $("weather-legend").hidden=true;readAs(null);
                info.textContent="Snowfall grid unavailable · point guidance · "+timeLabel;
              }
              renderEvidence();
              if(w.grid&&!image) throw Error("Snowfall frame unavailable");
            }),
          });
          if (!active() || !player) return;
          shouldAutoplay=false;
          snowDraw=()=>void player.select(Number(picker.value));
          if(!frames.length){
            info.textContent="No six-hour snowfall forecast available during this advisory";
            getMap()?.snowfall(null);getMap()?.snowPoints([]);$("weather-legend").hidden=true;readAs(null);
          }
        }
      } catch {
        if (!active()) return;
        snowDraw = null;
        readAs(null);
        snowSummaries.clear();
        getMap()?.snowCover(null);
        getMap()?.snowfall(null);
        getMap()?.snowPoints([]);
        controls.replaceChildren();
        $("weather-legend").hidden = true;
        info.textContent = mode === "snow-now" ? "Recent snow cover unavailable" : "Recent snow forecast unavailable";
        renderEvidence();
      }
      if (active()) snowTimer = setTimeout(() => void update(), 15 * 60000);
    };
    await update();
  }

  /** NOAA SNODAS: one-day snow depth change or water held in the snow, for any of the last seven days. */
  async function showSnowpack(epoch: number) {
    const source = await moduleAt("command-snowpack");
    if (destroyed || epoch !== weatherEpoch) return;
    const info = $("weather-time"), controls = $("weather-controls");
    const request = new AbortController();
    snowRequest = request;
    const active = () => epoch === weatherEpoch && !request.signal.aborted;
    $("weather-source").replaceChildren(
      el("p", "NOAA SNODAS daily estimate on a 1 km grid: a snow model corrected with satellite, aircraft and ground readings. Use it for a watershed, not a single road or slope."),
      el("p", "Depth can drop because snow settles, not only because it melts. Map labels give the change or total in snow water for the whole watershed above Millerton Lake (Upper San Joaquin) and Pine Flat Lake (Upper Kings). Snow water is not a runoff forecast. Clear areas have no snow or no estimate."),
      link("NOAA SNODAS at NSIDC", source.SNOWPACK_SOURCE));
    const view = el("select") as HTMLSelectElement, dayPicker = el("select") as HTMLSelectElement;
    view.setAttribute("aria-label", "Snowpack view");
    view.append(new Option("Change in 24 hours", "change"), new Option("Water held in snow", "water"));
    view.value = "change";
    dayPicker.setAttribute("aria-label", "Snowpack day");
    let snapshot: Awaited<ReturnType<typeof source.loadSnowpack>> = null, drawing = 0, followLatest = true;
    const clear = (message: string) => {
      snowDraw = null;
      getMap()?.snowfall(null);
      getMap()?.snowPoints([]);
      $("weather-legend").hidden = true;
      $("weather-issued").textContent = "";
      info.textContent = message;
    };
    const draw = async () => {
      const entry = snapshot?.days.find((d: any) => String(d.valid) === dayPicker.value);
      if (!snapshot || !entry) return;
      const { coordinates, legend, stale } = snapshot, turn = ++drawing, change = view.value === "change";
      info.textContent = "Loading…";
      const when = change ? localForecastTime.formatRange(entry.valid - 24 * 3600000, entry.valid) : localForecastTime.format(entry.valid);
      const file = change ? entry.change : entry.water;
      if (!file) { clear("No 24-hour change for this day · the day before is missing from NOAA"); return; }
      try {
        const image = await source.loadSnowpackImage(file, coordinates, request.signal);
        if (!active() || turn !== drawing) return;
        snowDraw = () => {
          if (weatherSuspended || !active()) return;
          getMap()?.snowPoints(source.snowpackPoints(entry, change ? "change" : "water"));
          return getMap()?.snowfall(image);
        };
        if (!await drawSnow()) throw Error("Snowpack picture could not be displayed");
        if (!active() || turn !== drawing) return;
        // One short line in the strip. The watershed totals are on the map, and in full in Details with the exact period.
        info.textContent = (change ? "Snow depth change" : "Water held in snow") + (stale ? " · Old estimate" : "") + " · to " + stripTime.format(entry.valid).replace(",","");
        $("weather-issued").textContent = (change ? "Estimated change · " : "Estimated total · ") + when + (stale ? " · NOAA has not posted a newer day" : "") +
          ` · Snow water ${change ? "change" : "total"}: ` + source.snowpackSummary(entry, change ? "change" : "water") + " · NOAA SNODAS, latest day " + localForecastTime.format(snapshot.days.at(-1)!.valid);
        colors(change ? legend.change : legend.water, change ? "Snow depth change · inches" : "Water in the snow · inches", "Clear where there is no snow or no estimate");
        const spot = change ? `24 hours to ${stripTime.format(entry.valid).replace(",", "")}` : stripTime.format(entry.valid).replace(",", "");
        readAs(r => r.keyReader(image, change ? legend.change : legend.water, {
          title: (label: string) => change ? `Snow depth ${label === "Within 1" ? "within 1 in of the day before" : label.replace(/^\S+( to \S+)?/, n => `${n} in`)}` : `${label} in of water in the snow`,
          detail: `${spot}\nNOAA SNODAS estimate`, clear: { title: "No snow here", detail: `${spot}\nOr no estimate` } }));
      } catch {
        if (active() && turn === drawing) clear("Snowpack map unavailable for this day");
      }
    };
    view.onchange = () => void draw();
    dayPicker.onchange = () => { followLatest = dayPicker.value === String(snapshot?.days.at(-1)?.valid); void draw(); };
    const update = async () => {
      try {
        const next = await source.loadSnowpack(request.signal);
        if (!active()) return;
        if (!next) throw Error("Snowpack not published");
        const chosen = dayPicker.value;
        snapshot = next;
        dayPicker.replaceChildren(...[...next.days].reverse().map((d: any) => new Option(localForecastTime.format(d.valid), String(d.valid))));
        dayPicker.value = !followLatest && next.days.some((d: any) => String(d.valid) === chosen) ? chosen : String(next.days.at(-1)!.valid);
        if (!controls.children.length) {
          const row = el("div", undefined, "snowpack-controls");
          row.append(view, dayPicker);
          controls.replaceChildren(row);
          $("weather-extra").replaceChildren(button("Fit watersheds", () => { getMap()?.focus(source.SNOWPACK_VIEW as [number, number, number, number], true); pane("map"); }));
        }
        await draw();
      } catch {
        if (!active()) return;
        if (!snapshot) { controls.replaceChildren(); clear("Sierra snowpack unavailable"); }
      }
      // The estimate changes once a day; an hourly check is enough to pick up the new one.
      if (active()) snowTimer = setTimeout(() => void update(), 60 * 60000);
    };
    await update();
  }

  /** NOAA National Water Model: how wet the top 16 inches are against past winters, and where forecast rain meets wet ground. */
  async function showGround(epoch: number, at?: number) {
    const source = await moduleAt("soil-saturation");
    if (destroyed || epoch !== weatherEpoch) return;
    const info = $("weather-time"), controls = $("weather-controls");
    const request = new AbortController();
    snowRequest = request;
    const active = () => epoch === weatherEpoch && !request.signal.aborted;
    const view = el("select") as HTMLSelectElement, dayPicker = el("select") as HTMLSelectElement;
    view.setAttribute("aria-label", "Ground view");
    view.append(new Option("How wet it is", "wetness"), new Option("Rain on wet ground", "flag"));
    dayPicker.setAttribute("aria-label", "Ground estimate day");
    let snapshot: Awaited<ReturnType<typeof source.loadSoil>> = null, drawing = 0, followNow = true;
    const clear = (message: string) => {
      snowDraw = null;
      getMap()?.snowfall(null);
      getMap()?.snowPoints([]);
      $("weather-legend").hidden = true;
      $("weather-issued").textContent = "";
      info.textContent = message;
    };
    const draw = async () => {
      if (!snapshot) return;
      const { coordinates, legend, flag, days, stale } = snapshot, turn = ++drawing, rain = view.value === "flag";
      const day = days.find((d: any) => String(d.valid) === dayPicker.value);
      dayPicker.hidden = rain;
      info.textContent = "Loading…";
      if (rain && !flag) { clear("Rain on wet ground not checked · no current NWS rain forecast"); return; }
      if (!rain && !day) { clear("No ground estimate for this day"); return; }
      try {
        const image = await source.loadSoilImage(rain ? flag!.file : day!.file, coordinates, request.signal);
        if (!active() || turn !== drawing) return;
        snowDraw = () => {
          if (weatherSuspended || !active()) return;
          getMap()?.snowPoints(rain ? source.soilFlagPoints(snapshot) : source.soilPoints(snapshot, day));
          return getMap()?.snowfall(image);
        };
        if (!await drawSnow()) throw Error("Ground picture could not be displayed");
        if (!active() || turn !== drawing) return;
        const old = stale ? " · Old estimate" : "";
        info.textContent = rain ? source.soilFlagSummary(flag!) + old
          : `Ground wetness · ${day!.forecast ? "forecast " : ""}${stripTime.format(day!.valid).replace(",", "")}${old}`;
        $("weather-issued").textContent = rain
          ? `${localForecastTime.formatRange(flag!.start, flag!.end)} · NWS rain forecast issued ${localForecastTime.format(flag!.issued)} · ground estimate ${localForecastTime.format(snapshot!.valid)}`
          : `${day!.forecast ? "Model forecast for" : "Estimate for"} ${localForecastTime.format(day!.valid)} · ${Math.round(day!.wetPercent)}% of Fresno County in its wettest quarter`;
        if (rain) colors(legend.flag, "Forecast rain in 24 hours, on wet ground", "Clear: under 1 inch, or ground not in its wettest quarter by then");
        else colors(legend.wetness, "Compared with the same spot on past winter days", "Clear where there is no soil estimate");
        const spot = rain ? "24 hours, within the next 5 days" : `${day!.forecast ? "Forecast for" : "Estimate for"} ${stripTime.format(day!.valid).replace(",", "")}`;
        readAs(r => r.keyReader(image, rain ? legend.flag : legend.wetness, rain
          ? { title: (label: string) => `${label.replace(" or more", "+")} of rain on wet ground`, detail: spot, clear: { title: "Not marked", detail: "Under 1 in of rain, or drier ground" } }
          : { title: (label: string) => label, detail: `${spot}\nAgainst past winters at this spot`, clear: { title: "No soil estimate here", detail: spot } }));
      } catch {
        if (active() && turn === drawing) clear("Ground saturation map unavailable");
      }
    };
    view.onchange = () => void draw();
    dayPicker.onchange = () => { followNow = dayPicker.value === String(snapshot?.valid); void draw(); };
    const update = async () => {
      try {
        const next = await source.loadSoil(request.signal);
        if (!active()) return;
        if (!next) throw Error("Ground saturation not published");
        const chosen = dayPicker.value, first = !snapshot;
        snapshot = next;
        dayPicker.replaceChildren(...[...next.days].reverse().map((d: any) => new Option(
          `${d.valid === next.valid ? "Now" : d.forecast ? "Forecast" : "Past"} · ${stripTime.format(d.valid).replace(",", "")}`, String(d.valid))));
        dayPicker.value = !followNow && next.days.some((d: any) => String(d.valid) === chosen) ? chosen : String(next.valid);
        $("weather-source").replaceChildren(
          ...source.soilTrends(next).map((line: string) => el("p", line)),
          el("p", "NOAA National Water Model estimate for the top 16 inches of soil on a 1 km grid, not a sensor reading. Soils differ, so compare a spot with its own past winters (1993 to 2023), not one town with another."),
          el("p", "Rain on wet ground marks 1 inch or more of NWS forecast rain in 24 hours, within five days, where the ground is forecast to be wetter by then than on 3 of 4 past winter days. In winter 2022–23, places forecast to get that much rain had a flood or slide report about three times as often on wet ground as on drier ground. Most marked places still had none."),
          el("p", "High in the Sierra some of this falls as snow and does not run off right away. Hard rain can still flood pavement, burn scars and clogged drains on dry ground. The NWS flash flood guidance is not used, because for this area it is a fixed number that does not change as the ground gets wetter."),
          link("NOAA National Water Model", source.SOIL_SOURCE));
        if (first) {
          // A card can ask for the day the ground is forecast to be soaked. Otherwise marked rain comes first.
          if (at !== undefined && next.days.some((d: any) => d.valid === at)) { dayPicker.value = String(at); followNow = false; }
          else view.value = next.flag?.first != null ? "flag" : "wetness";
          const row = el("div", undefined, "snowpack-controls");
          row.append(view, dayPicker);
          controls.replaceChildren(row);
          $("weather-extra").replaceChildren(button("Fit county", () => { getMap()?.focus(source.SOIL_VIEW, true); pane("map"); }));
        }
        await draw();
      } catch {
        if (!active()) return;
        if (!snapshot) { controls.replaceChildren(); clear("Ground saturation unavailable"); }
      }
      if (active()) snowTimer = setTimeout(() => void update(), 15 * 60000);
    };
    await update();
  }

  /** Rain headed for each creek's watershed, and how high the creek is forecast to get. Same records as the tables in Details. */
  async function showCreeks(epoch: number) {
    const info = $("weather-time"), request = new AbortController();
    snowRequest = request;
    const active = () => epoch === weatherEpoch && !request.signal.aborted;
    if (!getMap()?.creeks) { info.textContent = "Creeks is on the standard map · switch in the Views menu"; return; }
    const source = await moduleAt("creek-map");
    if (!active()) return;
    $("weather-source").replaceChildren(
      el("p", "Each shape is the land that drains to that creek's gauge, and its color is CNRFC's average rain over it for the next 3 days. White marks ground high enough for snow. Lower Los Gatos is drawn below the two creeks that feed it."),
      el("p", "\"31 of 44 runs hit 5 ft\" means that many of CNRFC's model runs reach the creek's action stage in the next 5 days. It shows when at least 1 in 10 do, and it does not change the card's color."),
      el("p", "Cards show the creek level in feet: now, then the forecast high. About 1 in 10 CNRFC model runs go above the \"could reach\" level. These are unofficial forecast points. A card takes the color NWS uses when the reading or forecast passes a published stage: yellow for action, orange for minor flood, red for moderate and purple for major. Most of these creeks have none, so a gray card does not mean safe."),
      link("CNRFC basin forecast", "https://www.cnrfc.noaa.gov/awipsProducts/RNOHD6RSA.php"));
    let shapes: any;
    try { shapes = await source.loadCreekShapes(request.signal); }
    catch { if (active()) info.textContent = "Watershed map unavailable · creek forecasts are in Details"; return; }
    if (!active()) return;
    const fit = () => getMap()?.focus([...(phone.matches ? source.CREEK_VIEW_PHONE : source.CREEK_VIEW)] as [number, number, number, number], true, 20);
    $("weather-extra").replaceChildren(button("Fit creeks", () => { fit(); pane("map"); }));
    const key = el("div", undefined, "creek-key"), title = el("strong", "Creek level");
    const entry = (name: string, kind: string) => { const n = el("span", name, "legend-band"), mark = el("i", undefined, "legend-swatch"); mark.dataset.level = kind; n.prepend(mark); return n; };
    key.append(title, entry("now", "now"), entry("forecast", "forecast"), entry("could reach", "reach"), entry("action stage", "stage"));
    const snowMark = entry("snow possible", "snow");
    $("weather-controls").replaceChildren(key);
    syncCreeks = () => {
      if (!active()) return;
      const {concerns, gauges} = getCreeks(), layer = source.creekLayer(shapes, concerns, gauges);
      snowDraw = () => { if (!weatherSuspended && active()) getMap()?.creeks(layer); };
      snowDraw();
      const issued = layer.creeks.map((c: any) => c.basin?.issued).filter(Boolean);
      const runs = gauges.map(g => g.properties?.gaugeDisplay?.range?.cycle).filter(Boolean);
      // Without this, a watershed with no white on it would read as all rain.
      const gap = layer.creeks.some((c: any) => ["partial", "unknown"].includes(c.basin?.snow)) ? " · snow unknown in places" : "";
      info.textContent = !layer.creeks.length ? "Creek forecasts not available"
        : issued.length ? `Rain to ${stripTime.format(Date.now() + 72 * 3600000).replace(",", "")}${gap}` : "Creek levels · no current rain forecast";
      $("weather-issued").textContent = [issued.length && `Rain issued ${localForecastTime.format(Math.max(...issued))}`,
        runs.length && `model runs from ${localForecastTime.format(Math.max(...runs))}`].filter(Boolean).join(" · ");
      if (layer.snow.length) key.append(snowMark); else snowMark.remove();
      colors(source.CREEK_RAIN, "in. of rain on each watershed, next 3 days", "", true);
    };
    syncCreeks();
    // From the whole county the watershed names do not fit, so step in to the six creeks unless a place is open. The keys above
    // change the map's height, and a map still at its opening view is framed again then, so wait for that first.
    if (!getSelection()) snowTimer = setTimeout(() => { if (active() && !weatherSuspended) fit(); }, 150);
  }

  /** How full the two lakes are and what they release, and the rivers they feed. Same records as Details. */
  async function showRivers(epoch: number) {
    const info = $("weather-time"), request = new AbortController();
    snowRequest = request;
    const active = () => epoch === weatherEpoch && !request.signal.aborted;
    if (!getMap()?.rivers) { info.textContent = "Rivers is on the standard map · switch in the Views menu"; return; }
    const source = await moduleAt("river-map");
    if (!active()) return;
    $("weather-source").replaceChildren(
      el("p", "Lake cards show the water stored as a share of the full lake. The red mark is where the space kept empty for floods begins. That limit moves with the season and the snowpack, and it can be reported a few days late. A lake card turns orange when the water is in that space."),
      el("p", "River cards show the level on each gauge's own scale, in feet. It is not the depth of the water, and two gauges cannot be compared. \"Steady\" means little change in the last hours. A card takes the color NWS uses when the reading or forecast passes a published stage: yellow for action, orange for minor flood, red for moderate and purple for major. Most of these gauges have none, so a gray card does not mean safe."),
      link("Lake reports (CDEC)", "https://cdec.water.ca.gov/reportapp/javareports?name=RES"));
    let lines: any;
    try { lines = await source.loadRiverLines(request.signal); }
    catch { if (active()) info.textContent = "River map unavailable · lake and river levels are in Details"; return; }
    if (!active()) return;
    const fit = () => getMap()?.focus([...(phone.matches && !matchMedia(UPRIGHT_PHONE).matches ? source.RIVER_VIEW_PHONE : source.RIVER_VIEW)] as [number, number, number, number], true, 20);
    $("weather-extra").replaceChildren(button("Fit rivers", () => { fit(); pane("map"); }));
    const entry = (name: string, kind: string) => { const n = el("span", name, "legend-band"), mark = el("i", undefined, "legend-swatch"); mark.dataset.level = kind; n.prepend(mark); return n; };
    const key = (title: string, ...entries: HTMLElement[]) => { const n = el("div", undefined, "creek-key"); n.append(el("strong", title), ...entries); return n; };
    const rivers = key("River", entry("gauge level", "river"), entry("county line", "county"));
    $("weather-controls").replaceChildren(key("Lake", entry("water now", "now"), entry("flood space starts", "limit")), rivers);
    syncRivers = () => {
      if (!active()) return;
      const layer = source.riverLayer(lines, getRivers());
      snowDraw = () => { if (!weatherSuspended && active()) getMap()?.rivers(layer); };
      snowDraw();
      info.textContent = layer.cards.length ? "Latest readings" : "Lake and river levels not available";
      const read = layer.lakes.filter((l: any) => l.time !== null).map((l: any) => `${l.name.replace(" Lake", "")} ${localForecastTime.format(l.time)}`);
      $("weather-issued").textContent = read.length ? `Lake readings: ${read.join(", ")}` : "";
    };
    syncRivers();
    // As in Creeks: the keys change the map's height first.
    if (!getSelection()) snowTimer = setTimeout(() => { if (active() && !weatherSuspended) fit(); }, 150);
  }

  function suspendWeather() {
    if (weatherSuspended) return;
    weatherSuspended = true;
    putReading();
    forecastPlayer?.pause();
    weatherViews[weatherMode]?.suspend();
    if (weatherMode === "clouds") cloudView?.suspend();
    if (weatherMode === "rain") {getMap()?.rain(null); if (placePoints.length) getMap()?.gustPoints([]);}
    if (weatherMode === "gust" || weatherMode === "gust-now") {getMap()?.gust(null); getMap()?.gustPoints([]); getMap()?.windFlow?.(null);}
    if (weatherMode === "creeks") getMap()?.creeks?.(null);
    if (weatherMode === "rivers") getMap()?.rivers?.(null);
    if (weatherMode.startsWith("snow-") || weatherMode === "ground") {
        getMap()?.snowCover(null);
      getMap()?.snowfall(null);
      getMap()?.snowPoints([]);
    }
  }
  function resumeWeather() {
    if (
      !weatherSuspended || !visible()
    )
      return;
    weatherSuspended = false;
    putReading();
    weatherViews[weatherMode]?.resume();
    if (weatherMode === "rain" && drainRainRefresh?.()) return;
    if (weatherMode === "clouds") cloudView?.resume();
    if (resumeFrame?.(weatherMode === "rain")) return;
    void drawSnow();
    gustDraw?.();
    if (weatherMode === "rain" && lastRain) {
      if (lastRain.cycle.end > Date.now()) {void getMap()?.rain(lastRain); if (placePoints.length) getMap()?.gustPoints(placePoints);}
      else
        $("weather-time").textContent =
          "Selected forecast expired · choose a current window";
    }
  }
  function pauseWeather() {
    onProductChange();
    readAs(null);
    syncRainSources = undefined; drainRainRefresh = undefined;
    if (syncCreeks) getMap()?.creeks?.(null);
    syncCreeks = undefined;
    if (syncRivers) getMap()?.rivers?.(null);
    syncRivers = undefined;
    rainPreparation?.abort(); rainPreparation = undefined;
    forecastPlayer?.destroy();
    forecastPlayer = undefined;
    resumeFrame = null;
    seekFrame = null;
    onFrame(null);
    snowRequest?.abort();
    snowDraw = null;
    snowSummaries.clear();
    clearTimeout(snowTimer);
    getMap()?.snowCover(null);
    getMap()?.snowfall(null);
    getMap()?.snowPoints([]);
    getMap()?.gust(null);
    getMap()?.gustPoints([]);
    getMap()?.windFlow?.(null);
    clearTimeout(gustTimer);
    clearTimeout(rainTimer);
    rainDelivery?.destroy(); rainDelivery = undefined;
    weatherSuspended = !visible();
    lastRain = null;
    placePoints = [];
    gustDraw = null;
    weatherEpoch++;
    forecastRequest?.abort();
    weatherViews.radar?.close();
    cloudView?.close();
    getMap()?.rain(null);
    weatherMode = "off";
    $("weather-dock").hidden = true;
    getMap()?.weatherFocus(false);
    onMode("off", false);
    $<HTMLSelectElement>("weather").value = "off";
    $("weather-controls").replaceChildren();
    $("weather-purpose").hidden = true;
    $("weather-time").hidden = true;
    delete $("weather-dock").dataset.advisory;
    $("weather-legend").hidden = true;
    $("weather-details").hidden = true;
    $("weather-issued").textContent = '';
    $("weather-note").textContent = legendSignature = "";
    $("weather-extra").replaceChildren();
    renderEvidence();
  }
  let legendSignature='';
  function colors(bands: readonly any[],title='',note='',scale=false) {
    const box = $("weather-legend");
    box.hidden = false;
    const signature=JSON.stringify([bands,title,note,scale]);
    if(signature===legendSignature)return;
    legendSignature=signature;
    box.replaceChildren();
    // Amount classes read as one scale; named colours (clouds, snow cover) stay separate.
    box.toggleAttribute('data-scale',scale);
    if(title)box.append(el('strong',title));
    for (const b of bands) {
      const span = el("span", undefined, "legend-band"),
        swatch = el("i", undefined, "legend-swatch");
      swatch.style.backgroundColor = b.color;
      if (b.line) swatch.classList.add("line");
      const label = String(b.label ?? b.value);
      // On a scale each colour starts at its own lower limit. A colour without a number keeps a blank, so it stays in line.
      if (scale) span.title = label;
      span.append(swatch, document.createTextNode(scale ? /^[\d.]+\+?/.exec(label)?.[0] ?? "\u00a0" : label));
      box.append(span);
    }
    // The caution stays with the map for screen readers and in Weather details; only the wide view shows it in the strip.
    if(note)box.append(el('small',note));
    $("weather-note").textContent=note;
  }

  async function mountForecastPlayer<Frame, Value>({frames,picker,key,load,render,validate,epoch,autoplay=false,onError,onSettled,onRequested,firstPlayable=0,startAt=firstPlayable,pace}: {
    frames: Frame[]; picker: HTMLInputElement | HTMLSelectElement; key(frame: Frame): string;
    load(frame: Frame, signal: AbortSignal): Promise<Value>;
    /** `stage` draws the picture, then runs the label once the new time is the nearer one, so words and numbers always
     *  belong to a published time. */
    render(value: Value, frame: Frame, index: number, stage: (draw: (options: {durationMs?: number; onMiddle: () => void}) => any, label: () => void) => Promise<void>): void | Promise<void>;
    /** Milliseconds from one frame to the next while playing. */
    pace: number;
    validate?(value: Value, frame: Frame): Promise<void>;
    epoch: number; autoplay?: boolean; onError?: () => void;
    onSettled?: () => void;
    onRequested?: (frame: Frame) => void;
    firstPlayable?: number; startAt?: number;
  }) {
    forecastPlayer?.destroy();
    let requestedIndex = frames.findIndex(frame => key(frame) === picker.value), renderedIndex = -1;
    let timeline: ReturnType<Modules['forecast-timeline']['createForecastTimeline']> | undefined;
    const indexed=picker.type!=='range';
    if(indexed){
      const {createForecastTimeline}=await moduleAt('forecast-timeline');
      if(epoch!==weatherEpoch)return undefined;
      timeline=createForecastTimeline({frames,selectedStart:(frames[requestedIndex] as any)?.start,first:phone.matches?firstPlayable:0,
        label:weatherMode==='gust'?'Gust forecast timeline':'Rain forecast timeline',emptyLabel:'No matching forecast windows',
        format:(start:number,end:number,frame:any)=>frame.layer===''?'72-hour overview':start===end?localForecastTime.format(start):localForecastTime.formatRange(start,end)});
      picker=timeline.input;
      $("weather-controls").replaceChildren(timeline.element);
    }
    const selectIndex = (at: number) => {
      requestedIndex = at;
      if(at>=0 && at<frames.length) {onRequested?.(frames[at]);onFrame((frames[at] as any).start||null);}
      return player.select(at);
    };
    const play = button("Play", () => {
      if (player.playing) player.pause();
      else void player.play();
    });
    play.setAttribute("aria-label", "Play forecast animation");
    play.disabled = frames.length-firstPlayable < 2;
    const stepButton=(label:string,icon:string,offset:number)=>{
      const b=button('',()=>void selectIndex(Math.max(0,Math.min(frames.length-1,requestedIndex+offset))));
      b.setAttribute('aria-label',label);const glyph=el('calcite-icon');glyph.setAttribute('icon',icon);glyph.setAttribute('scale','s');b.append(glyph);return b;
    };
    const previous=stepButton('Previous forecast frame','chevron-left',-1),next=stepButton('Next forecast frame','chevron-right',1);
    const status = el("span", undefined, "forecast-playback-status");
    status.setAttribute("role", "status");
    const player = createForecastPlayback({frames,load,validate,firstPlayable,startAt,ahead:2,
      glide: () => getMap()?.glides?.() ? pace : 0, settle: () => getMap()?.settleWeather?.(),
      available: () => epoch === weatherEpoch && !weatherSuspended && visible(),
      changed: ({playing,status: phase,index}: any) => {
        if (epoch !== weatherEpoch) return;
        previous.disabled=index<=0;next.disabled=index>=frames.length-1||!frames.length;
        play.textContent = playing ? "Pause" : "Play";
        play.setAttribute("aria-label", playing ? "Pause forecast animation" : "Play forecast animation");
        play.setAttribute("aria-pressed", String(playing));
        status.textContent = !frames.length ? "No playable forecast frames" : phase === "buffering" || phase === "loading" ? "Loading…"
          : phase === "error" ? "Frame unavailable · playback stopped"
          : frames.length < 2 ? "One forecast frame available"
          : index >= 0 ? `${index + 1} of ${frames.length}` : "Choose a forecast time";
        status.hidden=false;
        status.dataset.phase = !frames.length || phase === "error" || frames.length < 2 ? "message" : phase === "buffering" || phase === "loading" ? "loading" : "count";
        if (phase === "error") onError?.();
        // select() first emits paused for the old index; wait for the requested
        // frame to settle before a source refresh can replace its player.
        if (!playing && (phase === "error" || phase === "paused" && index === requestedIndex)) queueMicrotask(() => onSettled?.());
      },
      render: async (value, frame, index, {durationMs}) => {
        if (epoch !== weatherEpoch) return;
        await render(value,frame,index,async(draw,label)=>{
          let labelled = false;
          const once = () => {
            if (labelled || epoch !== weatherEpoch) return;
            labelled = true;
            renderedIndex = index; requestedIndex = index;
            onFrame((frame as any).start||null);
            if(timeline)timeline.setIndex(index);
            else picker.value = key(frame);
            label();
          };
          if (await draw({...(durationMs ? {durationMs} : {}), onMiddle: once}) === false) throw Error("Forecast frame could not be displayed");
          once();
        });
      },
    });
    forecastPlayer = player;
    resumeFrame = (force = false) => {
      if (epoch !== weatherEpoch || forecastPlayer !== player || requestedIndex < 0 || !force && requestedIndex === renderedIndex) return false;
      void selectIndex(requestedIndex);
      return true;
    };
    // A tap on the week's bars: the frame that holds that moment, or the nearest one within three hours.
    seekFrame = at => {
      const times = frames as unknown as {start: number; end: number}[];
      let index = times.findIndex(f => f.start && f.start <= at && f.end > at);
      if (index < 0) index = times.reduce((best, f, i) => f.start && Math.abs(f.start-at) <= 3*3600000 && (best < 0 || Math.abs(f.start-at) < Math.abs(times[best].start-at)) ? i : best, -1);
      if (epoch !== weatherEpoch || index < 0) return false;
      if (index !== requestedIndex || player.playing) void selectIndex(index);
      return true;
    };
    const controls=$("weather-controls"),existing=[...controls.children];
    controls.replaceChildren(play,previous,...existing.slice(0,1),next,...existing.slice(1),status);
    const selectFrame = () => {
      void selectIndex(indexed?Number(picker.value):frames.findIndex(frame => key(frame) === picker.value));
    };
    if(picker.type==='range')picker.oninput=selectFrame;else picker.onchange=selectFrame;
    const selected = requestedIndex;
    if (selected >= 0 && await selectIndex(selected) && autoplay) await player.play({automatic:true});
    return player;
  }

  async function showGust(epoch: number, advisory?: AdvisoryTiming, preferNws = false, autoplay = false, at?: number) {
    const source = await moduleAt("command-gust");
    if (epoch !== weatherEpoch) return;
    forecastPlayer?.destroy();
    forecastPlayer = undefined;
    const info = $("weather-time"), items = $("weather-source"), controls = $("weather-controls");
    const previousTime = Number(controls.querySelector<HTMLInputElement>('input[type="range"]')?.dataset.forecastStart);
    forecastRequest?.abort();
    const request = new AbortController();
    forecastRequest = request;
    clearTimeout(gustTimer);
    controls.replaceChildren();
    readAs(null);
    getMap()!.gust(null);
    getMap()!.gustPoints([]);
    $("weather-legend").hidden = true;
    info.textContent = "Checking current gust forecasts…";
    items.replaceChildren(
      el("p", "Regional HRRR model forecast of surface gusts. Clear areas are outside coverage or have missing values."),
      link("NOAA HRRR model", "https://rapidrefresh.noaa.gov/hrrr/"),
    );
    try {
      const forecast = await source.loadGustForecast(request.signal, {preferNws});
      const { manifest, windows, snapshot } = forecast;
      if (epoch !== weatherEpoch || request.signal.aborted) return;
      items.replaceChildren(...(forecast.provider === 'nws' ? [
        el("p", "NWS gust forecasts at nine named sample locations. Values apply to those samples; coverage between them is unassessed."),
        el("p", "Regional HRRR unavailable. Showing current NWS samples."),
        ...(snapshot as {sites:any[]}).sites.filter((site: any) => site.error).map((site: any) => el("p", `${site.name} · source check failed`)),
        link("NWS Hanford", "https://www.weather.gov/hnx/"),
      ] : [el("p", manifest.attribution), link("NOAA HRRR model", "https://rapidrefresh.noaa.gov/hrrr/")]));
      const picker = el("select") as HTMLSelectElement;
      picker.setAttribute("aria-label", "Gust forecast time");
      const frames = advisory ? model.advisoryForecastFrames(windows, advisory) : windows;
      if (advisory && !frames.length) picker.append(new Option("No matching forecast times", ""));
      for (const step of frames) picker.append(new Option(localForecastTime.format(step.start), String(step.start)));
      const retained = windows.find((step: {start:number; end:number}) => step.start === previousTime &&
        (advisory ? model.advisoryForecastWindow([step], advisory) : step.end >= Date.now()));
      const asked = at === undefined ? undefined
        : frames.reduce((a: any, b: any) => !a || Math.abs(b.start - at) < Math.abs(a.start - at) ? b : a, undefined);
      const initial = retained || asked || (advisory ? model.advisoryForecastWindow(windows, advisory) : windows[0]);
      picker.value = initial ? String(initial.start) : "";
      controls.replaceChildren(picker);
      await mountForecastPlayer({frames,picker,key:(step: any)=>String(step.start),epoch,autoplay,pace:PACE.hour,
        onError: forecast.provider === 'hrrr' ? () => void showGust(epoch,advisory,true,false) : undefined,
        load: async (step: any, signal: AbortSignal) => {
          if (forecast.provider === 'hrrr') {
            const [local, sites, answers] = await Promise.all([source.loadGustImage(manifest, step.entry, signal), loadPlaces(), moduleAt("weather-answers")]);
            const image: any = await widen("gust", local, step.start);
            return {image, points: image.sample ? answers.gustPlaces(sites, image.sample, localForecastTime.format(step.start), source.gustColor) : []};
          }
          const features = source.gustPointFeatures(snapshot, step.start);
          if (!features.length) throw Error("Selected NWS forecast time is unavailable");
          return {features};
        },
        render: (value: any,step: any,_index,stage) => {
          const valid = forecast.provider==='nws'?localForecastTime.formatRange(step.start,step.end):localForecastTime.format(step.start);
          const short = forecast.provider==='nws'?stripRange(step.start,step.end):stripTime.format(step.start).replace(",","");
          const draw = (options?: {durationMs?: number; onMiddle: () => void}) => {
            if (weatherSuspended) return;
            if (forecast.provider === "nws") {getMap()?.gust(null);getMap()?.gustPoints(value.features);}
            else return getMap()?.gust(value.image,options);
          };
          gustDraw = () => {if (forecast.provider !== "nws") drawPlaces(value.points);return draw();};
          return stage(draw,()=>{
          if (forecast.provider !== "nws") drawPlaces(value.points);
          if (forecast.provider === 'nws') {
            const issued = Math.min(...value.features.map((feature: any) => feature.properties.issued));
            info.textContent = `Wind gusts · ${short} · ${value.features.length}/9 places`;
            $("weather-issued").textContent=`Valid ${valid} · NWS samples, earliest issue ${localForecastTime.format(issued)}`;
          } else {
            info.textContent = `Wind gusts · ${short}`;
            $("weather-issued").textContent=`Valid ${valid} · HRRR model run ${localForecastTime.format(Date.parse(manifest.run))}${value.image.wide ? ` · GFS run ${localForecastTime.format(value.image.wideRun)}` : ''}`;
          }
          colors(source.gustLegend,forecast.provider === 'nws' ? "mph gusts at sample places" : "mph gusts", value.image?.wide ? WIDE_NOTE : "",true);
          readAs(forecast.provider === "nws" ? null : r => r.gustReader(value.image,source.gustLegend,short));
          });
        },
      });
      if (destroyed || epoch!==weatherEpoch || request.signal.aborted) return;
      if (!frames.length) info.textContent = "No gust forecast time available during this alert";
    } catch {
      if (epoch === weatherEpoch && !request.signal.aborted)
        info.textContent = "Current regional gust forecast unavailable";
    }
    if (epoch === weatherEpoch) {
      clearTimeout(gustTimer);
      gustTimer = setTimeout(() => {
        if (epoch === weatherEpoch) void showGust(epoch, advisory);
      }, 15 * 60000);
    }
  }

  /** Gusts measured at weather stations: what the wind is doing, beside what was forecast for the same spot. */
  async function showStationWind(epoch: number) {
    const [source, gusts] = await Promise.all([moduleAt("station-wind"), moduleAt("command-gust")]);
    if (destroyed || epoch !== weatherEpoch) return;
    const info = $("weather-time"), request = new AbortController();
    forecastRequest?.abort();
    forecastRequest = request;
    const active = () => epoch === weatherEpoch && !request.signal.aborted;
    $("weather-source").replaceChildren(
      el("p", "A small dot is a station with light wind. A disc with a number is a gust of 25 mph or more, larger and warmer in color as it gets stronger. Every gust is the station's latest, up to 2 hours old. Tap any dot for its number, time, 24-hour high and the forecast there."),
      el("p", "45 mph is about where NWS Hanford issues wind advisories, and 58 mph is where NWS calls wind damaging. An empty ring is a station with no recent gust report, which does not mean calm. The moving lines are not measured: they are the HRRR forecast wind for the hour in the key, sped up to show which way it blows. A question mark is a sensor to doubt: its readings do not fit together, it is far above its neighbors, or it has stopped moving. It is never named as the highest. Few stations stand above 8,000 feet, where the strongest wind is often forecast."),
      link("NWS station observations", source.STATION_SOURCE));
    // The model hour nearest to now, for "Forecast here" on each station. The stations do not wait for it.
    let forecast: ((lon: number, lat: number) => {mph: number; when: string} | null) | undefined;
    // The same hour's wind, moving under the numbers. It is a forecast, and the key says so.
    let flow: {field: unknown; when: string} | null = null;
    const readForecast = async () => {
      const found = await gusts.loadGustForecast(request.signal);
      if (found.provider !== "hrrr") return;
      const step: any = found.windows[0], image = await gusts.loadGustImage(found.manifest, step.entry, request.signal);
      if (image.wind) flow = {field: image.wind, when: scanTime.format(step.start).replace(":00", "")};
      forecast = (lon, lat) => {
        const mph = image.sample(lon, lat)?.gust;
        return Number.isFinite(mph) ? {mph: mph as number, when: scanTime.format(step.start).replace(":00", "")} : null;
      };
    };
    let snapshot: Awaited<ReturnType<typeof source.loadStationWind>> | undefined;
    const draw = () => {
      if (!active() || !snapshot) return;
      const features = source.stationFeatures(snapshot, forecast), top = source.windSummary(snapshot);
      gustDraw = () => { if (!weatherSuspended && active()) { getMap()?.gustPoints(features); getMap()?.windFlow?.(flow?.field ?? null); } };
      gustDraw();
      const at = (x: {name: string; time: number; mph: number}) => `${x.mph} mph at ${x.name}, ${stripTime.format(x.time).replace(",", "")}`;
      info.textContent = top.line ? top.line : top.stations ? "No gusts reported in the last 2 hours" : "No station readings in the last 2 hours";
      $("weather-issued").textContent = [top.day && `Highest in 24 hours: ${at(top.day)}`, `${top.gusts} of ${top.stations} stations reporting gusts`,
        top.doubtful.length && `Doubtful: ${top.doubtful.map((r: any) => r.name).join(", ")}`, `Checked ${localForecastTime.format(Date.parse(snapshot.generatedAt))}`].filter(Boolean).join(" · ");
      // The highest is often off the screen or under other numbers, so one tap goes to it.
      const best = top.shown;
      if (best) $("weather-controls").replaceChildren(button("Show it", () => { pane("map"); getMap()?.focus([best.lon - .12, best.lat - .09, best.lon + .12, best.lat + .09], true); }));
      else $("weather-controls").replaceChildren();
      if (features.length) colors(flow ? [...source.STRENGTHS, {color: "#cbf4fc", label: `Forecast wind, ${flow.when}`, line: true}] : source.STRENGTHS, "", "Empty ring: no recent gust report. ? marks a doubtful sensor");
      else $("weather-legend").hidden = true;
    };
    const update = async () => {
      try {
        const next = await source.loadStationWind(request.signal);
        if (!active()) return;
        const first = !snapshot;
        snapshot = next;
        draw();
        // The forecast zooms out to the coast. The stations are only in the county, so the first look frames them.
        const spots = next.rows as {lon: number; lat: number}[];
        if (first && spots.length && !getSelection()) snowTimer = setTimeout(() => {
          const lon = spots.map(r => r.lon), lat = spots.map(r => r.lat);
          if (active() && !weatherSuspended) getMap()?.focus([Math.min(...lon), Math.min(...lat) - (phone.matches ? .3 : 0), Math.max(...lon), Math.max(...lat)], true, phone.matches ? 30 : 40);
        }, 150);
      } catch {
        if (!active()) return;
        // Readings already on the map keep their own times and leave when they are old.
        if (snapshot) draw(); else info.textContent = "Measured wind unavailable";
      }
      await readForecast().then(draw, () => {});
      if (active()) gustTimer = setTimeout(() => void update(), 5 * 60000);
    };
    await update();
  }

  async function showRain(epoch: number, advisory?: AdvisoryTiming, autoplay = false, at?: number) {
    const source = await moduleAt("command-rain");
    if (destroyed || epoch !== weatherEpoch) return;
    const { precipitationTimeline } = await moduleAt("watershed-timeline-model");
    if (destroyed || epoch !== weatherEpoch) return;
    const controls = $("weather-controls"), info = $("weather-time"), items = $("weather-source");
    const active = () => !destroyed && epoch === weatherEpoch;
    let updating = false, queued = false;
    let desiredWindow = at === undefined ? currentRainWindow : null;
    const rainStart = at; // Play from the overview begins with the rain the card named, not with dry hours
    const sourceKey = () => JSON.stringify(precipitationTimeline(getTimeline(),Date.now()).windows
      .map((w: NonNullable<typeof currentRainWindow>) => [w.layer,w.issue,w.start,w.end]));
    let knownSourceKey = sourceKey();
    const drain = () => {
      if (!active() || !queued || updating || !visible() || forecastPlayer?.playing) return false;
      queued = false;
      void update();
      return true;
    };
    const requestUpdate = () => { queued = true; drain(); };
    drainRainRefresh = drain;
    syncRainSources = () => {
      const next = sourceKey();
      if (next === knownSourceKey) return;
      knownSourceKey = next;
      requestUpdate();
    };
    const clearRain = () => {
      lastRain = null; readAs(null); getMap()?.rain(null); $("weather-legend").hidden = true;
      info.textContent = "Current rainfall frame unavailable · source may have updated. Choose Rain again to retry.";
    };
    async function update(autoplay = false) {
      updating = true;
      clearTimeout(rainTimer);
      // Keep the existing controls/player usable while a candidate manifest loads.
      const request = new AbortController(); rainPreparation = request;
      const preparing = () => active() && !request.signal.aborted && rainPreparation === request;
      const currentRequest = () => active() && !request.signal.aborted && forecastRequest === request;
      let delivery: typeof rainDelivery, installed = false;
      try {
        delivery = await source.createCommandRainDelivery({baseUrl:new URL("data/prepared-weather/",root),signal:request.signal});
        if (!preparing()) return;
        let timeline = getTimeline();
        if (advisory && !timeline) {
          try {
            const response = await fetch(new URL("data/watershed-timeline.json",root), {
              signal:AbortSignal.any([request.signal,AbortSignal.timeout(6000)]),credentials:"omit",cache:"no-store",
            });
            if (response.ok) timeline = await response.json();
          } catch { /* Direct overview stays available outside an advisory. */ }
        }
        if (!preparing()) return;
        // The collector may have arrived while the advisory fallback was awaiting.
        timeline = getTimeline() ?? timeline;
        knownSourceKey = sourceKey(); queued = false;
        if (forecastPlayer?.playing) { queued = true; return; }
        const previousWindow = desiredWindow;
        forecastPlayer?.destroy(); forecastPlayer = undefined; resumeFrame = null;
        rainDelivery?.destroy(); forecastRequest?.abort();
        forecastRequest = request; rainPreparation = undefined;
        rainDelivery = delivery; installed = true;
        const currentDelivery = delivery;
        const allWindows = source.rainForecastWindows(currentDelivery.windows,precipitationTimeline(timeline,Date.now()).windows,Date.now());
        const windows = advisory ? allWindows.filter((w: any)=>model.advisoryForecastWindow([w],advisory)) : allWindows;
        const choose = el("select") as HTMLSelectElement;
        choose.setAttribute("aria-label","Rain forecast window");
        if (!advisory) choose.append(new Option("72-hour overview",""));
        else if (!windows.length) choose.append(new Option("No matching forecast windows",""));
        for (const w of windows) choose.append(new Option(date(w.start)+" · 6 h",String(w.layer)));
        const retained = windows.find((w: any)=>w.start===previousWindow?.start && w.end===previousWindow?.end);
        const wanted = at, asked = wanted === undefined ? undefined : windows.find((w: any)=>w.end>wanted);
        at = undefined; // a tap picks the opening frame once; later refreshes keep whatever the person moved to
        const opening = retained ?? asked ?? (advisory ? windows[0] : undefined);
        if (opening) choose.value=String(opening.layer);
        controls.replaceChildren(choose);
        const frames = [...(!advisory?[{layer:"",start:0,end:0}]:[]),...windows];
        await mountForecastPlayer({frames,picker:choose,key:(w: any)=>String(w.layer),epoch,autoplay,pace:PACE.sixHours,firstPlayable:advisory?0:1,
          startAt:advisory?0:Math.max(1,rainStart===undefined?1:frames.findIndex((w: any)=>w.layer!==""&&w.end>rainStart)),
          load:async(w: any,signal: AbortSignal)=>{
            const published: any = await currentDelivery.load(w.layer===""?null:w,signal);
            const rain: any = await withSurface(published, fields => fields.rainSurface(published.blob,source.rainLegend));
            if (!rain.blob) return widen("rain", rain);
            try {
              const [sites, answers] = await Promise.all([loadPlaces(), moduleAt("weather-answers")]);
              // The picture never waits on the note: it joins the title when the county outline is there to read against.
              const note = Promise.resolve(county).then(shape => shape ? answers.readCountyRain(rain, shape) : "").catch(() => "");
              return {...await widen("rain", rain), note, points: answers.rainPlaces(sites, rain, await answers.rainPixels(rain.blob), source.rainLegend, localForecastTime.formatRange(rain.cycle.start,rain.cycle.end))};
            } catch { return rain; } // the map still shows the rain without numbers
          },
          validate:(rain: any,w: any)=>currentDelivery.validate(rain,w.layer===""?null:w,request.signal),
          onError:()=>{if(currentRequest())clearRain();},
          onSettled:drain,
          onRequested:(w: any)=>{desiredWindow=w.layer===""?null:w;},
          render:async(rain: any,w: any,_index,stage)=>{
            if(!currentRequest())return;
            // Pause can occur during presentation. Retain the playing frame's
            // intent now; a later explicit selection can still supersede it.
            if (forecastPlayer?.playing) desiredWindow = w.layer===""?null:w;
            await stage(options=>weatherSuspended?undefined:getMap()?.rain(rain,options),()=>{
            if(!currentRequest())return;
            currentRainWindow = w.layer===""?null:w;
            lastRain=rain;
            drawPlaces(rain.points ?? []);
            const title=(note: string)=>{info.textContent=`${rain.cycle.hours}-hour rain · ${stripRange(rain.cycle.start,rain.cycle.end)}${!rain.legend.length?' · none mapped':note&&` · ${note}`}${previousWindow&&!retained?' · Previous window no longer published':''}`;};
            title("");
            void rain.note?.then((note: string)=>{if(note&&currentRequest()&&lastRain===rain)title(note);});
            $("weather-issued").textContent=`Valid ${localForecastTime.formatRange(rain.cycle.start,rain.cycle.end)} · WPC issued ${localForecastTime.format(rain.cycle.issue)}${rain.wide ? ` · GFS run ${localForecastTime.format(rain.wideRun)}` : ''}`;
            colors(source.rainLegend??rain.legend,`inches in ${rain.cycle.hours} h`,[advisory?'Gauges show current observations.':'', rain.wide ? WIDE_NOTE : ''].filter(Boolean).join(' '),true);
            readAs(r=>r.rainReader(rain,source.rainLegend,stripRange(rain.cycle.start,rain.cycle.end)));
            items.replaceChildren(el("p","Published rainfall accumulation, shown with the F.R.O.G. amount scale. Clear areas may be below 0.01 inch, outside coverage or missing. Roads, gauges and facilities show current context."),
              el("p",rain.delivery?.method==='prepared' ? "Prepared from WPC · "+date(rain.delivery.preparedAt)+" · source revision checked" : "Direct WPC delivery · prepared data unavailable or superseded"),
              link("WPC forecast source","https://www.wpc.ncep.noaa.gov/qpf/qpf2.shtml"));
            });
          },
        });
        if (!currentRequest()) return;
        if (!frames.length) {clearRain();info.textContent="No rainfall forecast window overlaps this alert";}
      } catch {
        if (preparing()) {forecastPlayer?.pause();clearRain();}
        if (currentRequest()) clearRain();
      } finally {
        if (!installed) delivery?.destroy();
        if (rainPreparation === request) rainPreparation = undefined;
        updating = false;
        if (active()) {
          rainTimer=setTimeout(requestUpdate,source.RAIN_REFRESH_INTERVAL);
          if (queued) queueMicrotask(drain);
        }
      }
    }
    await update(autoplay);
  }

  /** HRRR forecast cloud volume with 10 m wind trails: classic Watch's player, drawn by whichever map Command has
   *  (a ray-marched volume on the 3D county scene, a custom layer on MapLibre). */
  async function showClouds(epoch: number, autoplay = false) {
    if (!cloudView) {
      const [mod, answers] = await Promise.all([moduleAt("watch-forecast-cloud-ui"), moduleAt("weather-answers")]);
      if (destroyed || epoch !== weatherEpoch) return;
      cloudView = mod.installForecastClouds({
        // The map can be rebuilt (3D failure falls back to MapLibre), so look it up on every call.
        session: {
          cloudsAround: () => { const map = getMap(); return !!map && 'cloudsAround' in map; }, // the 3D map
          prepareClouds: (volume: any) => { const map = getMap(); return map && 'prepareClouds' in map ? (map as any).prepareClouds(volume) : undefined; },
          forecastClouds: (volume: any, onFailure?: () => void, options?: any) => getMap()?.forecastClouds(volume, undefined, onFailure, options),
          forecastWind: (field: any, options?: any) => getMap()?.forecastWind(field, options),
        },
        info: $("weather-time"), items: $("weather-source"), source: link, visible, describe: answers.skyNote,
        reading: (hour: any) => readAs(hour && (r => r.cloudReader(hour.volume, stripTime.format(hour.valid).replace(",", "")))),
      });
    }
    $("weather-controls").append(cloudView.controls);
    colors([{ label: "Thicker modeled cloud", color: "#f4f8fb" }, { label: "Shaded cloud", color: "#8f9db0" },
      { label: "Rain falling", color: "#4d6180" }, { label: "Snow falling", color: "#c2d4eb" }],
      "HRRR forecast clouds", "Lines: 10 m wind direction for the same hour; their speed is illustrative.");
    cloudView.open({autoplay: autoplay && !matchMedia("(prefers-reduced-motion: reduce)").matches});
    if (weatherSuspended) cloudView.suspend();
  }

  async function chooseWeather(mode: WeatherMode, advisory?: AdvisoryTiming, autoplay = false, at?: number) {
    const rainWindow = currentRainWindow;
    pauseWeather();
    weatherSuspended = !visible();
    weatherMode = mode;
    $<HTMLSelectElement>("weather").value = mode;
    if (advisory) $("weather-dock").dataset.advisory = mode;
    $("weather-dock").dataset.mode = mode;
    const epoch = weatherEpoch;
    const request = new AbortController();
    forecastRequest = request;
    onMode(mode, !advisory && mode !== "off");
    if (mode === "off") { getMap()?.resize(); updateMap(); return; }
    $("weather-dock").hidden = false;
    await ensureMap();
    if (epoch !== weatherEpoch || !getMap()) return;
    // An alert opens its own forecast beside the gauges that matter to it, so those keep their full cards.
    getMap()!.weatherFocus(!advisory);
    updateMap();
    const controls = $("weather-controls"),
      info = $("weather-time"),
      items = $("weather-source");
    info.hidden = false;
    $("weather-details").hidden = false;
    info.textContent = "Loading…";
    $("weather-purpose").hidden = !advisory && getSelection()?.kind !== "burn-scar";
    $("weather-purpose").textContent = getSelection()?.kind === "burn-scar" && mode === "rain" ? "Forecast rainfall · recent burn perimeter context"
      : mode === "radar" ? "Recent precipitation · observed scans, not a forecast"
      : mode === "clouds" ? "Forecast clouds and surface wind · next 12 hours, not rainfall"
      : mode === "snow-pack" ? "Daily snowpack estimate · not a forecast"
      : mode === "gust-now" ? "Measured at weather stations · not a forecast"
      : mode === "gust" ? "Expected gusts during this alert"
      : mode === "rain" ? "Expected rainfall during this alert" : "Expected new snowfall during this alert";
    if (mode === "snow-pack") {
      await showSnowpack(epoch);
      return;
    }
    if (mode === "creeks") {
      await showCreeks(epoch);
      return;
    }
    if (mode === "rivers") {
      await showRivers(epoch);
      return;
    }
    if (mode === "ground") {
      await showGround(epoch, at);
      return;
    }
    if (mode.startsWith("snow-")) {
      await showSnow(mode, epoch, rainWindow, advisory, autoplay, at);
      return;
    }
    if (mode === "gust") {
      await showGust(epoch, advisory, false, autoplay, at);
      return;
    }
    if (mode === "gust-now") {
      await showStationWind(epoch);
      return;
    }
    if (mode === "clouds") {
      await showClouds(epoch, autoplay);
      return;
    }
    if (mode === "rain") {
      await showRain(epoch, advisory, autoplay, at);
    } else {
      if (!weatherViews[mode]) {
        const mod = await moduleAt("watch-regional-radar-ui");
        if (epoch !== weatherEpoch) return;
        const options = {
          stepControls:true,
          // Satellite cloud tops use their own colours and coarse blocks: off until asked for, so the map shows radar only.
          startClouds:false,
          annotate: async (image: any, ramp: any) => { const a = await moduleAt("weather-answers"); 
            // The picture never waits on the note: without the outline yet, the scan shows its time alone.
            const shape = await Promise.race([county, new Promise(done => setTimeout(done, 1500))]);
            return shape ? a.echoNote(await a.readCountyEcho(image, ramp, shape)) : ""; },
          session: getMap()!,
          info,
          items,
          source: link,
          visible,
          reading: (scan: any) => readAs(scan && (r => r.radarReader(scan.image, scan.ramp, scan.legend, `Radar ${scanTime.format(scan.time)}`))),
          renderColors: (title: string, bands: any[]) => {
            colors(bands,title);
          },
        };
        weatherViews[mode] = mod.installRegionalRadar(options);
      }
      const view = weatherViews[mode];
      controls.append(view.controls);
      if (mode === "radar") {
        $("weather-extra").append(view.cloudButton,view.cloudStatus,view.cloudLegend);
      }
      view.open({autoplay: autoplay && !matchMedia("(prefers-reduced-motion: reduce)").matches});
      if (weatherSuspended) view.suspend();
    }
  }
  async function selectWeather(mode: WeatherMode, {at, autoplay = false}: {at?: number; autoplay?: boolean} = {}) {
    if (destroyed) return;
    advisoryRequest?.abort();
    advisoryWeatherId = undefined;
    const pending = chooseWeather(mode, undefined, autoplay, at), epoch = weatherEpoch;
    try { await pending; } catch {
      if (!destroyed && epoch === weatherEpoch) {
        pauseWeather();
        notify("Weather display unavailable. Try another product.");
      }
    }
  }

  const picker = $<HTMLSelectElement>("weather");
  const onSelect = () => {if(isWeatherMode(picker.value)) void selectWeather(picker.value);};
  const onVisibility = () => {if(!visible()) suspendWeather(); else resumeWeather();};
  picker.addEventListener("change", onSelect);
  document.addEventListener("visibilitychange", onVisibility);
  phone.addEventListener("change", onVisibility);
  return {
    select: selectWeather,
    /** Move the open layer to this time. False when the layer or the time is not on the map now. */
    seek(mode: WeatherMode, at: number) {return !destroyed && mode === weatherMode && !!seekFrame?.(at);},
    syncAdvisory: syncAdvisoryWeather,
    syncSources() { if (!destroyed) { syncRainSources?.(); syncCreeks?.(); syncRivers?.(); } },
    requestAutoplay(id: string) {advisoryPlaybackIntent = id;},
    suspend: suspendWeather, resume: resumeWeather,
    invalidateScope() {
      if(destroyed) return;
      advisoryRequest?.abort(); checkedAdvisory = undefined; advisoryWeatherId = undefined;
      advisoryPlaybackIntent = undefined; currentRainWindow = null; pauseWeather();
    },
    viewportChanged() {if(!destroyed) weatherViews.radar?.viewportChanged();},
    get snapshot() {return {mode: weatherMode, window: currentRainWindow ? {...currentRainWindow} : null} as const;},
    snowSummaryFor(watershed: string) {return snowSummaries.get(watershed);},
    destroy() {
      if(destroyed) return;
      destroyed = true; advisoryRequest?.abort(); pauseWeather();
      document.removeEventListener("visibilitychange", onVisibility);
      phone.removeEventListener("change", onVisibility);
      picker.removeEventListener("change", onSelect);
    },
  };
}
