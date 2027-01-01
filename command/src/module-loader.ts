import type { Modules, ModuleLoader } from "./module-contracts.ts";

type FunctionExports<T> = {[K in keyof T]: T[K] extends (...args: never[]) => unknown ? K : never}[keyof T];
const exportsByModule = {
  "alert-list": ["groupAlerts", "rankAlerts", "alertStage", "alertWhen", "alertWhere", "alertGlance", "amountsLine", "nwsAlertColor"],
  "auth": ["setupAuth"],
  "report-icon": ["reportIcon", "stateIcon"],
  "say-it": ["sayIt", "areaFacts", "alertFacts", "alertAsk", "withPeople", "countyFacts", "heaviestRain"],
  "command-assets": ["createCommandAssets"],
  "command-data": ["createCommandFeeds", "riverConcerns", "roadConcerns", "alertConcerns", "careUtilityAreas"],
  "command-gust": ["loadGustForecast", "gustPointFeatures", "loadGustImage", "gustColor"],
  "command-model": ["createCommandState", "routeState", "advisoryForecastMode", "geometryBounds", "nwsBadge"],
  "command-rain": ["createCommandRainDelivery"],
  "command-private": ["createCommandPrivate", "taskRows", "buildCommandBriefing"],
  "command-private-ui": ["mountCommandPrivate"],
  "command-drainage": ["drainageTrace", "drainageQueue", "pumpSummary"],
  "pump-readiness-ui": ["createPumpReadiness"],
  "power-line-glow": ["powerLineStates"],
  "command-reference": ["loadFloodZones", "floodZoneSummary", "createCameraVideo", "loadPowerNetwork", "powerAreaReview", "nearbySites", "networkLineConcern", "mileLabel"],
  "command-search": ["createCommandSearch"],
  "command-snow": ["loadSnowAdvisory", "loadSnowCover", "loadSnowForecast", "loadSnowGrid", "loadSnowGridImage", "snowWindow"],
  "command-snowpack": ["loadSnowpack", "loadSnowpackImage", "snowpackPoints", "snowpackSummary"],
  "city-model": ["cityRows", "cityPostRows", "citySandbagRow", "cityBriefing", "cityWeather", "loadCityWeather", "citiesFor", "facebookPage", "facebookEmbed"],
  "city-sheet": ["citySheet", "sheetFile", "loadMeasuredRain"],
  "creek-map": ["loadCreekShapes", "creekLayer", "creekList", "creekAnswer"],
  "watch-areas": ["loadWaterContacts", "watchAreas", "whoToCall", "areaLayer", "areaShape", "alertsFor", "orderAreas"],
  "burn-scar-watch": ["burnScarAreas", "officialRisk"],
  "agency-sheet": ["agencySheet", "agencyFile"],
  "public-map": ["publicMapFacts", "publicMapSheet", "loadRain", "alertsKey"],
  "report-picture": ["drawWeatherMap", "drawBars", "drawLevel", "inchText", "loadReportWeather", "loadSpotRain", "agencyPicture", "levelSeries", "scarHours"],
  "agency-report": ["reportRecipients", "agencyReport", "mailLink", "replyBy", "spotLines"],
  "river-map": ["loadRiverLines", "riverLayer", "riverList", "riverAnswer", "riverGlance"],
  "command-weather-player": ["createForecastPlayback"],
  "focus-card": ["focusCard", "focusOrder", "focusNext"],
  "day-cards": ["dayCards", "dayMap", "dayLook"],
  "eoc-model": ["current"],
  "gfs-wide": ["createWideWeather"],
  "forecast-changes": ["forecastChanges", "changesSince", "seenNow", "remember", "heldCreeks"],
  "forecast-timeline": ["createForecastTimeline"],
  "mill-creek-flood-areas": ["loadMillCreekFloodAreas", "millCreekPicture", "millCreekNotes"],
  "satellite-water": ["loadSatelliteWater", "loadSatelliteReplay", "loadSatelliteReplayDay", "satelliteWaterCaption", "satelliteWaterNotes"],
  "sdk": ["loadCoreSdk"],
  "station-wind": ["loadStationWind", "stationFeatures", "windSummary", "loadMeasuredLine"],
  "soil-saturation": ["loadSoil", "loadSoilImage", "soilPoints", "soilFlagPoints", "soilTrends", "soilAnswer", "soilFlagSummary", "soakingAhead"],
  "storm-ahead": ["stormAhead", "loadFloodOutlook", "floodLine", "floodPeak", "floodNotable", "loadKeyMessages"],
  "storm-peak": ["stormPeak", "peakKinds"],
  "weather-field": ["rainSurface","snowSurface"],
  "weather-readout": ["rainReader","gustReader","snowReader","keyReader","radarReader","cloudReader"],
  "weather-answers": ["loadRainAnswer", "loadGustAnswer", "loadRadarAnswer", "readCountyEcho", "echoNote", "snowAnswer", "loadPlaces", "gustPlaces", "rainPlaces", "rainPixels", "unavailable"],
  "week-ahead": ["loadWeek", "loadOutlooks", "weekTable", "weekDays", "blockHour", "weekTime", "shade"],
  "week-two": ["loadWeekTwo", "weekTwoLines"],
  "who-affected": ["loadHomes", "affectedScope", "homesIn", "affected", "countyPower"],
  "watch-regional-radar-ui": ["installRegionalRadar"],
  "watch-forecast-cloud-ui": ["installForecastClouds"],
  "watch-terrain-map": ["createWatchTerrain"],
  "county-scene-map": ["createWatchTerrain"],
  "watch-watershed-data": ["loadWatershedRain"],
  "watershed-timeline-model": ["precipitationTimeline"],
} as const satisfies {[K in keyof Modules]: readonly FunctionExports<Modules[K]>[]};

export function validateModule<K extends keyof Modules>(name: K, value: unknown): Modules[K] {
  if (!Object.hasOwn(exportsByModule, name)) throw Error("Unknown Command module: " + name);
  if (!value || typeof value !== "object") throw Error("Invalid Command module: " + name);
  for (const key of exportsByModule[name]) {
    if (typeof (value as Record<string, unknown>)[key] !== "function")
      throw Error(`Command module ${name} is missing function ${key}`);
  }
  // The only runtime assertion: dynamic imports cannot be statically resolved
  // from a deployment URL. Names and required exports are checked above.
  return value as Modules[K];
}

export function createModuleLoader(root: URL,
  importModule: (url: string) => Promise<unknown> = url => import(/* @vite-ignore */ url),
): ModuleLoader {
  return async name => {
    if (!Object.hasOwn(exportsByModule, name)) throw Error("Unknown Command module: " + name);
    return validateModule(name, await importModule(new URL(`lib/${name}.js`, root).href));
  };
}
