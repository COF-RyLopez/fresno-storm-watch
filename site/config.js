/** Public configuration only. Never put a password, token, or client secret here. */
export const CONFIG = Object.freeze({
  nwsLayerUrl: 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/WWA/watch_warn_adv/FeatureServer/1',
  pollMs: 300_000,
  staleMs: 420_000,
  requestTimeoutMs: 25_000,
  timeZone: 'America/Los_Angeles',
  // Public base URL of the R2 bucket fsw-county-3d (prepared county 3D tiles). Empty: the scene uses locally built tiles.
  county3dBaseUrl: 'https://pub-944a953f92854bf8ac95141098d199ca.r2.dev/',
  // The 3D map's ground is painted from Overture Maps vector tiles. true: read the county extracts in county3dBaseUrl/base/
  // (scripts/build-county3d-base.mjs, uploaded with the other county 3D tiles); false: read Overture's hosted tiles for
  // this release directly (tiles.overturemaps.org, open CORS; Overture keeps only recent releases, so bump it or switch
  // to the extracts before this one is retired).
  county3dGroundExtracts: false,
  county3dGroundRelease: '2026-11-18.0',
  environment: {
    pollMs:300_000,
    // Checked on the same 15-minute rhythm as the gauges (rivers.staleMs below): at 7 minutes a current rain forecast dropped out of river Details.
    weatherCheckMaxAgeMs:22*60_000,
    radarMaxAgeMs:20*60_000,
    qpfMaxAgeMs:24*3_600_000,
    snapshotPollMs:60_000,
    collectorMaxAgeMs:45*60_000
  },
  cameras: {
    pollMs:300_000,
    staleMs:420_000,
    imagePollMs:60_000,
    imageMaxAgeMs:300_000,
    requestTimeoutMs:20_000
  },
  rivers: {
    baseUrl: 'https://api.water.noaa.gov/nwps/v1',
    pollMs: 300_000,
    // The published copy is reused until it is 15 minutes old and looked at again every 5, so a working check can be 20 minutes old.
    staleMs: 22 * 60_000,
    requestTimeoutMs: 25_000,
    observationMaxAgeMs: 2 * 3_600_000,
    forecastMaxAgeMs: 24 * 3_600_000,
    defaultHorizonHours: 72
  },
  arcgis: {
    portalUrl: 'https://cofgisonline.maps.arcgis.com',
    // Optional saved Web Scene in the official county Scene Viewer. Public item ID only.
    // Esri's photorealistic preview is not yet supported inside this custom app.
    photorealisticSceneId: 'c01a4396e54448e59b83cfb4bf40ebd7',
    // Set true only after the county enables the basemap and verifies the saved scene.
    photorealisticVerified: false,
    // Fill with the public Client ID of an OAuth credential for USER authentication.
    clientId: 'e28Weknl3iEXyQsF',
    authNamespace: 'fresno-storm-watch-prototype-v1'
  }
});
