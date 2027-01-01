import type { Concern, FeedState } from "./contracts.ts";

export type Bounds = [number, number, number, number];
export interface Camera { center: [number, number]; zoom: number; pitch: number; bearing: number }
export interface CommandState {
  view: string; selected: string | null; camera: Camera | null; filter: string;
  query: string; mobile: string; weather: string; concerns: Concern[];
}
export interface FeedOptions {
  baseUrl?: URL;
  onChange?: (value: FeedState) => void;
  fetchImpl?: typeof fetch;
  /** "sample" reads the Oct 29 Samsara export instead of the live collector file (?snowfleet=sample). */
  snowFleet?: "live" | "sample";
  /** County ArcGIS token for agency layers shared with the signed-in account; null when signed out. */
  getToken?: () => Promise<string | null>;
}
export interface TerrainOptions {
  container: string | HTMLElement;
  onSelect: (record: {id?: string; [key: string]: unknown}) => void;
  onError: (error: unknown) => void;
  /** Something is missing from the map background, in words for the person looking at it; null once it is whole again. */
  onNotice?: (notice: {kind: "tiles" | "context"; text: string} | null) => void;
  onCamera?: (camera: Camera) => void;
  onInspect?: (value: {name?:string;readout:string}) => void;
}
export interface PlaybackStatus {
  status: string; error?: unknown; playing: boolean; index: number; count: number;
}
export interface PlaybackOptions<Frame = unknown, Value = unknown> {
  frames: Frame[];
  load: (frame: Frame, signal: AbortSignal) => Promise<Value>;
  /** `durationMs` is set while playing without stops: how long the map takes to move into this frame. */
  render: (value: Value, frame: Frame, index: number, options: {durationMs?: number}) => void | Promise<void>;
  validate?: (value: Value, frame: Frame) => Promise<void>;
  changed?: (state: PlaybackStatus) => void;
  available?: () => boolean;
  reducedMotion?: () => boolean;
  dwell?: number;
  /** Milliseconds from one frame to the next, asked before each move; 0 shows frames one at a time instead. */
  glide?: () => number;
  /** Frames fetched ahead while playing without stops. */
  ahead?: number;
  /** Finish the move in hand quickly, because playback is pausing. */
  settle?: () => void;
  firstPlayable?: number;
  /** Where Play begins from the overview or the end; the first playable frame when left out. */
  startAt?: number;
  schedule?: typeof setTimeout;
  cancel?: typeof clearTimeout;
}
export interface ForecastPlayback {
  readonly playing: boolean;
  select(index: number): Promise<boolean>;
  play(options?: {automatic?: boolean}): Promise<boolean>;
  pause(): void;
  destroy(): void;
}

// The implementations remain external JS modules. These inferred surfaces are
// checked with their public JSDoc, rather than detached declaration shims.
export interface Modules {
  "alert-list": typeof import("../../site/lib/alert-list.js");
  "auth": typeof import("../../site/lib/auth.js");
  "say-it": typeof import("../../site/lib/say-it.js");
  "command-assets": typeof import("../../site/lib/command-assets.js");
  "command-data": typeof import("../../site/lib/command-data.js");
  "station-wind": typeof import("../../site/lib/station-wind.js");
  "command-gust": typeof import("../../site/lib/command-gust.js");
  "command-model": typeof import("../../site/lib/command-model.js");
  "command-rain": typeof import("../../site/lib/command-rain.js");
  "command-private": typeof import("../../site/lib/command-private.js");
  "command-private-ui": typeof import("../../site/lib/command-private-ui.js");
  "command-reference": typeof import("../../site/lib/command-reference.js");
  "command-drainage": typeof import("../../site/lib/command-drainage.js");
  "pump-readiness-ui": typeof import("../../site/lib/pump-readiness-ui.js");
  "power-line-glow": typeof import("../../site/lib/power-line-glow.js");
  "command-search": typeof import("../../site/lib/command-search.js");
  "command-snow": typeof import("../../site/lib/command-snow.js");
  "command-snowpack": typeof import("../../site/lib/command-snowpack.js");
  "city-model": typeof import("../../site/lib/city-model.js");
  "city-sheet": typeof import("../../site/lib/city-sheet.js");
  "agency-sheet": typeof import("../../site/lib/agency-sheet.js");
  "creek-map": typeof import("../../site/lib/creek-map.js");
  "report-icon": typeof import("../../site/lib/report-icon.js");
  "watch-areas": typeof import("../../site/lib/watch-areas.js");
  "public-map": typeof import("../../site/lib/public-map.js");
  "report-picture": typeof import("../../site/lib/report-picture.js");
  "agency-report": typeof import("../../site/lib/agency-report.js");
  "burn-scar-watch": typeof import("../../site/lib/burn-scar-watch.js");
  "river-map": typeof import("../../site/lib/river-map.js");
  "command-weather-player": typeof import("../../site/lib/command-weather-player.js");
  "day-cards": typeof import("../../site/lib/day-cards.js");
  "eoc-model": typeof import("../../site/lib/eoc-model.js");
  "gfs-wide": typeof import("../../site/lib/gfs-wide.js");
  "focus-card": typeof import("../../site/lib/focus-card.js");
  "forecast-changes": typeof import("../../site/lib/forecast-changes.js");
  "forecast-timeline": typeof import("../../site/lib/forecast-timeline.js");
  "mill-creek-flood-areas": typeof import("../../site/lib/mill-creek-flood-areas.js");
  "satellite-water": typeof import("../../site/lib/satellite-water.js");
  "sdk": typeof import("../../site/lib/sdk.js");
  "soil-saturation": typeof import("../../site/lib/soil-saturation.js");
  "storm-ahead": typeof import("../../site/lib/storm-ahead.js");
  "storm-peak": typeof import("../../site/lib/storm-peak.js");
  "weather-answers": typeof import("../../site/lib/weather-answers.js");
  "week-ahead": typeof import("../../site/lib/week-ahead.js");
  "week-two": typeof import("../../site/lib/week-two.js");
  "weather-readout": typeof import("../../site/lib/weather-readout.js");
  "weather-field": typeof import("../../site/lib/weather-field.js");
  "who-affected": typeof import("../../site/lib/who-affected.js");
  "watch-regional-radar-ui": typeof import("../../site/lib/watch-regional-radar-ui.js");
  "watch-forecast-cloud-ui": typeof import("../../site/lib/watch-forecast-cloud-ui.js");
  "watch-terrain-map": typeof import("../../site/lib/watch-terrain-map.js");
  "county-scene-map": typeof import("../../site/lib/county-scene-map.js");
  "watch-watershed-data": typeof import("../../site/lib/watch-watershed-data.js");
  "watershed-timeline-model": typeof import("../../site/lib/watershed-timeline-model.js");
}
export type ModuleLoader = <K extends keyof Modules>(name: K) => Promise<Modules[K]>;
export type TerrainMap = Awaited<ReturnType<Modules["watch-terrain-map"]["createWatchTerrain"]>>;

export interface CountySession { username: string; getToken(): Promise<string>; portal: unknown }
export type PrivateEvent = ReturnType<typeof import("../../site/lib/eoc-model.js").makeEvent>;
export interface PrivateState {
  allowed: Set<string>; username: string | null; incidents: PrivateEvent[];
  records: Record<string, PrivateEvent[]>; incident: string | null; period: string | null;
  captures: Array<{id: string; evidence: ReturnType<typeof import("../../site/lib/command-model.js").snapshotConcern>}>;
  loading: boolean; saving: boolean; error: string | null;
}
