export type Destination = "watch" | "work" | "briefing";
export interface Evidence {
  label: string;
  value: number | null;
  units: string;
  time: number | null;
  quality: string;
  source?: string;
  issued?: number;
  start?: number;
  end?: number;
  points?: Array<{ time: number; value: number }>;
}
export interface Concern {
  id: string;
  kind: string;
  name: string;
  change: string;
  time: number | null;
  timeLabel: string;
  quality: string;
  nextAction: string;
  group: number;
  review: boolean;
  sourceReview?: boolean;
  features: any[];
  evidence: Evidence[];
  details: string[];
  links: Array<{ label: string; url: string }>;
  revision?: string;
  alertTiming?: { start: number | null; end: number | null };
  alertZones?: string[];
  /** The NWS event number that stays the same when an alert is sent again. */
  alertEvent?: { vtec: string[]; issued: number | null; update: boolean };
  /** The alert's shape was drawn by NWS for this alert, not taken from its forecast zones. */
  ownOutline?: boolean;
  alertArea?: string;
  /** The whole NWS message, as sent. */
  alertText?: string;
  guidance?: {
    publisher: string; issued: number | null;
    what: string; where: string; when: string; impacts: string; source: string; instruction: string;
    tags: Array<{label:string; value:string}>;
    corridors: Array<{family:string; number:number; label:string}>;
  };
  watershed?: string;
  /** CNRFC rain and freezing level over the basin above each creek point. */
  basins?: Array<{ id: string; name: string; total: string; inches: number; snowLine: number | null; freezing: string; snow: string; snowText: string; heaviest: string | null;
    days: string[]; issued: number; top: number }>;
  /** CNRFC model runs beside the main forecast, one row per creek. */
  ranges?: Array<{ id: string; name: string; forecast: string; high: string; runs: number; cycle: number; end: number;
    peak: { from: number; to: number } | null; action: string | null; over: boolean; url: string }>;
  private?: boolean;
  mapGap?: string;
  memberIds?: string[];
  /** The cities list: affected cities first. */
  cityIds?: string[];
  /** A city facing something the others do not. */
  affected?: boolean;
  /** A Waze report that no public record matches (site/lib/unheard-model.js). */
  report?: { kind: string; minor: boolean; ask: string; left: boolean; members: string[]; headline: string; rows: Array<{ label: string; value: string; note?: string; hot?: boolean }>;
    say: { what: string; where: string; when: string; source: string }; sayAsk: string };
  /** A Caltrans closure or chain control (site/lib/state-roads-model.js). */
  stateRoad?: { picture: string; headline: string; rows: Array<{ label: string; value: string; note?: string; hot?: boolean }> };
  releaseTrend?: ReleaseTrend | null;
  forecastReview?: ForecastReview | null;
  powerRow?: any;
  networkGeometry?: any;
  /** Pictures this entry can show. */
  cameras?: LiveCamera[];
  /** On the "cameras" entry: the cameras to open for each creek, river, lake or burn scar. */
  cameraPlaces?: Record<string, LiveCamera[]>;
  trigger?: { lines: string[]; features?: any[]; relatedIds?: string[]; firstCharts?: string[]; question: string };
  utilityUpdate?: {
    publisher: string; text: string; customers: number | null;
    restoration: { key: string; label: string; passed: boolean; time?: number | null };
    estimateChange?: { type: string; previous: string; current: string; detected: number };
  };
}
export interface LiveCamera {
  id: string; record: string; name: string; publisher: "caltrans" | "alertcalifornia";
  imageUrl: string | null; videoUrl: string | null; pageUrl: string | null; usable: boolean; status: string; intervalMs: number;
}
export interface TrendPoint { time: number; value: number | null; kind?: string }
export interface TrendSeries { title: string; units: string; observed: TrendPoint[]; health: string; current: boolean; domain: [number, number] }
export interface ReleaseTrend {
  station: string; name: string; note: string; start: number; end: number; now: number;
  release: TrendSeries & { daily: boolean };
  markers: Array<{ time: number; value: number; current: boolean }>;
  gauges: Array<TrendSeries & { id: string; forecast: TrendPoint[]; forecastCurrent: boolean }>;
}
export interface FeedState {
  concerns: Concern[];
  reference: Concern[];
  features: any[];
  errors: Record<string, string>;
  checked: Record<string, number>;
  loading: boolean;
  watershedPending?: boolean;
  bundle?: any;
  power?: any;
  watersheds?: any;
  timeline?: any;
  counties?: any[];
  mapContext?: any;
  /** cityOutlook() and the last city website snapshot, from site/lib/city-model.js. */
  cities?: any;
  cityPosts?: any;
  burnRain?: any;
  /** Set when Waze reports were last compared with other records too long ago. */
  /** Caltrans lists that were last read too long ago. */
  stateRoadsOld?: string[];
  reportsOld?: { since: number | null } | null;
  /** The last few days of forecasts (scripts/build-forecast-history.mjs), to tell what changed. */
  forecastHistory?: any;
}

export interface ForecastReviewItem { label: string; value: string; sources?: string; nws?: number[]; model?: number[]; source?: string }
export interface ForecastReview { review: boolean; complete: boolean; spread: number | null; checked: number | null; window: { start: number; end: number } | null; items: ForecastReviewItem[] }
