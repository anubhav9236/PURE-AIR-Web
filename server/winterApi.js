/**
 * Server-side handler for PureAir Life Winter Hacks 2026 endpoints (`/api/winter*`).
 *
 * Shared across the Node production server, Vite dev/preview server, and the
 * Vercel serverless function (`api/winter.js`) so behaviour is identical everywhere.
 *
 * Live telemetry uses Open-Meteo Weather & Air Quality APIs (no key required)
 * and optionally OpenAQ v3 when `OPENAQ_API_KEY` is configured on the server.
 */

import { ALL_INDIAN_CITIES } from '../src/services/telemetry/cityCatalogue.js';
import { findNearestCpcbHub, INDIA_STATES_AND_UTS } from '../src/services/indiaLocations.js';
import { calculateCpcbAqi } from '../src/services/telemetry/cpcbAqi.js';
import { evaluateStationFreshness, haversineKm } from '../src/services/winter/stationComparison.js';
import { geocodeIndiaLocation, reverseGeocodeCoords } from './locationApi.js';
import {
  archiveReportToAws,
  getAwsIntegrationStatus,
  getCityAqiHistory,
  loadPreferencesFromAws,
  publishAlertToAws,
  recordAqiSnapshot,
  savePreferencesToAws
} from './awsClient.js';
import { consumeRateLimit } from './geminiProxy.js';

const CACHE_TTL_MS = 5 * 60_000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_JSON_BYTES = 128 * 1024;
const WINTER_RATE_LIMIT_MAX = 120;
const WINTER_RATE_WINDOW_MS = 60_000;

/** @type {Map<string, { count: number, resetAt: number }>} */
const winterRateBuckets = new Map();

function consumeWinterRateLimit(ip) {
  const now = Date.now();
  const bucket = winterRateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    winterRateBuckets.set(ip, { count: 1, resetAt: now + WINTER_RATE_WINDOW_MS });
    return { allowed: true };
  }
  bucket.count += 1;
  return { allowed: bucket.count <= WINTER_RATE_LIMIT_MAX };
}

const winterSweeper = setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of winterRateBuckets) {
    if (now > bucket.resetAt) winterRateBuckets.delete(ip);
  }
}, WINTER_RATE_WINDOW_MS);
winterSweeper.unref?.();

/** @type {Map<string, { expiresAt: number, payload: any }>} */
const telemetryCache = new Map();

function sendJson(res, status, payload) {
  if (typeof res.writeHead === 'function') {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
  } else {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
  }
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve({ ok: true, body: req.body });
  }
  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      bytes += chunk.length;
      if (bytes > MAX_JSON_BYTES) {
        aborted = true;
        resolve({ ok: false, status: 413, error: 'Request payload too large.' });
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      let parsedBody = {};
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        parsedBody = raw ? JSON.parse(raw) : {};
      } catch {
        resolve({ ok: false, status: 400, error: 'Malformed JSON body.' });
        return;
      }
      resolve({ ok: true, body: parsedBody });
    });
    req.on('error', () => {
      if (!aborted) resolve({ ok: false, status: 400, error: 'Failed to read request body.' });
    });
  });
}

async function fetchJsonWithTimeout(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Select the nearest Indian cities/towns from both the 37-city catalogue and
 * the 28-State/8-UT directory to compare regional air quality around any
 * selected coordinate in India.
 */
function pickNearbyCities(lat, lon, cityId) {
  const pool = [
    ...ALL_INDIAN_CITIES.map((c) => ({ id: c.id, name: c.name, lat: c.lat, lon: c.lon })),
    ...INDIA_STATES_AND_UTS.flatMap((s) =>
      s.locations.map((loc) => ({
        id: `${s.code}-${loc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name: loc.name,
        lat: loc.lat,
        lon: loc.lon
      }))
    )
  ];

  const deduped = [];
  const seen = new Set();
  for (const item of pool) {
    const key = item.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({ ...item, distanceKm: haversineKm(lat, lon, item.lat, item.lon) });
  }

  return deduped
    .toSorted((a, b) => a.distanceKm - b.distanceKm)
    .filter((c) => c.id !== cityId && c.distanceKm > 1)
    .slice(0, 5);
}

/**
 * Fetch optional official CPCB/SPCB CAAQMS station readings from data.gov.in
 * when `DATA_GOV_IN_API_KEY` is configured on the server.
 */
async function fetchCpcbStations(lat, lon) {
  const key = (process.env.DATA_GOV_IN_API_KEY || '').trim();
  if (!key) return [];
  const url = `https://api.data.gov.in/resource/3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69?api-key=${encodeURIComponent(key)}&format=json&limit=100`;
  const data = await fetchJsonWithTimeout(url);
  const records = Array.isArray(data?.records) ? data.records : [];
  if (records.length === 0) return [];

  /** @type {Map<string, any>} */
  const byStation = new Map();
  for (const rec of records) {
    const sLat = Number(rec.latitude);
    const sLon = Number(rec.longitude);
    if (!Number.isFinite(sLat) || !Number.isFinite(sLon)) continue;
    const dist = haversineKm(lat, lon, sLat, sLon);
    if (dist > 150) continue;
    const stName = String(rec.station || rec.city || 'CPCB Station');
    if (!byStation.has(stName)) {
      byStation.set(stName, {
        id: `cpcb-${stName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name: stName,
        city: rec.city || '',
        state: rec.state || '',
        lat: sLat,
        lon: sLon,
        distanceKm: dist,
        lastReportedAt: rec.last_update ? new Date(rec.last_update).toISOString() : null,
        provider: 'Official CPCB CAAQMS (data.gov.in)',
        pollutants: {}
      });
    }
    const entry = byStation.get(stName);
    const pid = String(rec.pollutant_id || '').toUpperCase();
    const avg = Number(rec.avg_value ?? rec.pollutant_avg);
    if (Number.isFinite(avg) && avg >= 0) {
      if (pid === 'PM2.5') entry.pollutants.pm25 = avg;
      else if (pid === 'PM10') entry.pollutants.pm10 = avg;
      else if (pid === 'NO2') entry.pollutants.no2 = avg;
      else if (pid === 'SO2') entry.pollutants.so2 = avg;
      else if (pid === 'CO') entry.pollutants.coMgM3 = avg;
      else if (pid === 'OZONE') entry.pollutants.o3 = avg;
    }
  }

  return [...byStation.values()]
    .map((st) => {
      const cpcb = calculateCpcbAqi(st.pollutants);
      return {
        id: st.id,
        name: st.name,
        lat: st.lat,
        lon: st.lon,
        distanceKm: st.distanceKm,
        pm25: st.pollutants.pm25 ?? null,
        pm10: st.pollutants.pm10 ?? null,
        no2: st.pollutants.no2 ?? null,
        o3: st.pollutants.o3 ?? null,
        so2: st.pollutants.so2 ?? null,
        co: st.pollutants.coMgM3 !== undefined ? st.pollutants.coMgM3 * 1000 : null,
        aqi: cpcb.aqi,
        aqiStandard: 'Indian CPCB NAQI',
        mainPollutant: cpcb.mainPollutant,
        lastReportedAt: st.lastReportedAt,
        provider: st.provider
      };
    })
    .toSorted((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999))
    .slice(0, 6);
}

/**
 * Fetch optional physical ground stations from OpenAQ v3 if OPENAQ_API_KEY is configured.
 * Searches 25 km first, then expands up to 100 km when no local station exists.
 */
async function fetchOpenAqStations(lat, lon) {
  const key = (process.env.OPENAQ_API_KEY || '').trim();
  if (!key) return [];
  for (const radius of [25000, 100000]) {
    const url = `https://api.openaq.org/v3/locations?coordinates=${lat},${lon}&radius=${radius}&limit=6`;
    const data = await fetchJsonWithTimeout(url, { 'X-API-Key': key });
    const results = Array.isArray(data?.results) ? data.results : [];
    if (results.length > 0) {
      return results.map((loc) => {
        const pm25 = loc.sensors?.find((s) => s.parameter?.name === 'pm25')?.latest?.value ?? null;
        const pm10 = loc.sensors?.find((s) => s.parameter?.name === 'pm10')?.latest?.value ?? null;
        const no2 = loc.sensors?.find((s) => s.parameter?.name === 'no2')?.latest?.value ?? null;
        const o3 = loc.sensors?.find((s) => s.parameter?.name === 'o3')?.latest?.value ?? null;
        const so2 = loc.sensors?.find((s) => s.parameter?.name === 'so2')?.latest?.value ?? null;
        const cpcb = calculateCpcbAqi({ pm25, pm10, no2, o3, so2 });
        return {
          id: `openaq-${loc.id}`,
          name: loc.name || loc.locality || `OpenAQ #${loc.id}`,
          lat: loc.coordinates?.latitude,
          lon: loc.coordinates?.longitude,
          distanceKm: Number.isFinite(loc.distance)
            ? Number((loc.distance / 1000).toFixed(1))
            : null,
          pm25,
          pm10,
          no2,
          o3,
          so2,
          aqi: cpcb.aqi,
          aqiStandard: 'Indian CPCB NAQI',
          mainPollutant: cpcb.mainPollutant,
          lastReportedAt: loc.datetimeLast?.utc || null,
          provider: 'OpenAQ v3 Physical Station'
        };
      });
    }
  }
  return [];
}

/**
 * Build live telemetry bundle for a city using Open-Meteo Air Quality & Weather APIs.
 */
export async function fetchLiveCityBundle({ cityId, name, lat, lon }) {
  const cacheKey = `${cityId}:${lat.toFixed(2)},${lon.toFixed(2)}`;
  const now = Date.now();
  const cached = telemetryCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.payload;
  }

  const nearby = pickNearbyCities(lat, lon, cityId);
  const batchLats = [lat, ...nearby.map((c) => c.lat)].join(',');
  const batchLons = [lon, ...nearby.map((c) => c.lon)].join(',');

  const aqUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality` +
    `?latitude=${lat}&longitude=${lon}` +
    `&current=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,us_aqi` +
    `&hourly=pm10,pm2_5,us_aqi` +
    `&forecast_days=1&timezone=auto`;

  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,weather_code` +
    `&hourly=temperature_2m,relative_humidity_2m,visibility` +
    `&forecast_days=1&timezone=auto`;

  const multiStationUrl =
    nearby.length > 1
      ? `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${batchLats}&longitude=${batchLons}&current=pm10,pm2_5,us_aqi&timezone=auto`
      : null;

  const [aqData, weatherData, multiData, cpcbStations, openAqStations] = await Promise.all([
    fetchJsonWithTimeout(aqUrl),
    fetchJsonWithTimeout(weatherUrl),
    multiStationUrl ? fetchJsonWithTimeout(multiStationUrl) : Promise.resolve(null),
    fetchCpcbStations(lat, lon),
    fetchOpenAqStations(lat, lon)
  ]);

  const fetchedAt = new Date().toISOString();
  const physicalStations = [...cpcbStations, ...openAqStations];
  const nearestHub = findNearestCpcbHub(lat, lon);

  if (!aqData?.current && !weatherData?.current && physicalStations.length === 0) {
    return {
      cityId,
      cityName: name,
      source: 'unavailable',
      provider: 'Unavailable',
      reliability: 'DATA UNAVAILABLE',
      aqiStandard: 'Indian CPCB NAQI',
      mainPollutant: null,
      aqi: null,
      usAqi: null,
      pm25: null,
      pm10: null,
      no2: null,
      o3: null,
      so2: null,
      co: null,
      temp: null,
      humidity: null,
      visibilityMeters: null,
      weatherCode: null,
      observedAt: null,
      fetchedAt,
      directStationAvailable: false,
      nearestStationName: nearestHub.name,
      nearestStationDistanceKm: nearestHub.distanceKm,
      stationCoverageNote: `Verified AQI data currently unavailable. Nearest known CPCB/SPCB network hub is ${nearestHub.name} (${nearestHub.distanceKm} km away).`,
      providerReadings: [],
      hourly: [],
      stations: [],
      error: 'Verified AQI data currently unavailable.'
    };
  }

  const curAq = aqData?.current || {};
  const curWx = weatherData?.current || {};
  const modelPm25 = Number.isFinite(Number(curAq.pm2_5))
    ? Number(Number(curAq.pm2_5).toFixed(1))
    : null;
  const modelPm10 = Number.isFinite(Number(curAq.pm10))
    ? Number(Number(curAq.pm10).toFixed(1))
    : null;
  const modelNo2 = Number.isFinite(Number(curAq.nitrogen_dioxide))
    ? Number(Number(curAq.nitrogen_dioxide).toFixed(1))
    : null;
  const modelO3 = Number.isFinite(Number(curAq.ozone))
    ? Number(Number(curAq.ozone).toFixed(1))
    : null;
  const modelSo2 = Number.isFinite(Number(curAq.sulphur_dioxide))
    ? Number(Number(curAq.sulphur_dioxide).toFixed(1))
    : null;
  const modelCo = Number.isFinite(Number(curAq.carbon_monoxide))
    ? Number(Number(curAq.carbon_monoxide).toFixed(1))
    : null;
  const usAqi = Number.isFinite(Number(curAq.us_aqi)) ? Math.round(Number(curAq.us_aqi)) : null;

  const modelCpcb = calculateCpcbAqi({
    pm25: modelPm25,
    pm10: modelPm10,
    no2: modelNo2,
    o3: modelO3,
    so2: modelSo2,
    coUgM3: modelCo
  });

  const temp = Number.isFinite(Number(curWx.temperature_2m))
    ? Number(Number(curWx.temperature_2m).toFixed(1))
    : null;
  const humidity = Number.isFinite(Number(curWx.relative_humidity_2m))
    ? Math.round(Number(curWx.relative_humidity_2m))
    : null;
  const weatherCode = Number.isFinite(Number(curWx.weather_code))
    ? Number(curWx.weather_code)
    : null;

  // Match visibility from the nearest hourly slot to the current observation time.
  const wxTimes = Array.isArray(weatherData?.hourly?.time) ? weatherData.hourly.time : [];
  const wxVis = Array.isArray(weatherData?.hourly?.visibility) ? weatherData.hourly.visibility : [];
  const currentTimeKey = typeof curWx.time === 'string' ? curWx.time.slice(0, 13) : '';
  let visIdx = wxTimes.findIndex((t) => typeof t === 'string' && t.startsWith(currentTimeKey));
  if (visIdx === -1 && wxVis.length > 0) visIdx = 0;
  const visibilityMeters =
    visIdx >= 0 && Number.isFinite(Number(wxVis[visIdx])) ? Number(wxVis[visIdx]) : null;

  const aqTimes = Array.isArray(aqData?.hourly?.time) ? aqData.hourly.time : [];
  const aqPm25 = Array.isArray(aqData?.hourly?.pm2_5) ? aqData.hourly.pm2_5 : [];
  const aqPm10 = Array.isArray(aqData?.hourly?.pm10) ? aqData.hourly.pm10 : [];
  const wxTemps = Array.isArray(weatherData?.hourly?.temperature_2m)
    ? weatherData.hourly.temperature_2m
    : [];
  const wxHums = Array.isArray(weatherData?.hourly?.relative_humidity_2m)
    ? weatherData.hourly.relative_humidity_2m
    : [];

  const hourly = aqTimes.slice(0, 24).map((timeStr, idx) => {
    const hPm25 = Number.isFinite(Number(aqPm25[idx]))
      ? Number(Number(aqPm25[idx]).toFixed(1))
      : null;
    const hAqi =
      hPm25 !== null
        ? calculateCpcbAqi({
            pm25: hPm25,
            pm10: Number.isFinite(Number(aqPm10[idx])) ? Number(aqPm10[idx]) : null
          }).aqi
        : null;
    const hVis = Number.isFinite(Number(wxVis[idx]))
      ? Number((Number(wxVis[idx]) / 1000).toFixed(2))
      : null;

    return {
      time: timeStr,
      hourLabel:
        typeof timeStr === 'string' && timeStr.length >= 16 ? timeStr.slice(11, 16) : String(idx),
      pm25: hPm25,
      pm10: Number.isFinite(Number(aqPm10[idx])) ? Number(Number(aqPm10[idx]).toFixed(1)) : null,
      aqi: hAqi,
      temp: Number.isFinite(Number(wxTemps[idx])) ? Number(wxTemps[idx]) : null,
      humidity: Number.isFinite(Number(wxHums[idx])) ? Number(wxHums[idx]) : null,
      visibilityKm: hVis
    };
  });

  // Build station comparison list: Official CPCB first, then OpenAQ physical stations, then Open-Meteo regional model grid.
  const stations = [...physicalStations];
  const multiList = Array.isArray(multiData) ? multiData : multiData ? [multiData] : [];
  const regionalTargets = [
    { id: cityId, name: `${name} (CAMS Model Grid)`, lat, lon, distanceKm: 0 },
    ...nearby
  ];

  for (const [idx, target] of regionalTargets.entries()) {
    const entry = idx === 0 ? aqData : multiList[idx];
    const c = entry?.current;
    if (!c) continue;
    const sPm25 = Number.isFinite(Number(c.pm2_5)) ? Number(Number(c.pm2_5).toFixed(1)) : null;
    const sPm10 = Number.isFinite(Number(c.pm10)) ? Number(Number(c.pm10).toFixed(1)) : null;
    const sCpcb = calculateCpcbAqi({ pm25: sPm25, pm10: sPm10 });
    stations.push({
      id: `om-${target.id}`,
      name: target.name,
      lat: target.lat,
      lon: target.lon,
      distanceKm: target.distanceKm,
      pm25: sPm25,
      pm10: sPm10,
      aqi: sCpcb.aqi,
      aqiStandard: 'Indian CPCB NAQI',
      lastReportedAt: c.time ? new Date(c.time).toISOString() : fetchedAt,
      provider: 'Open-Meteo CAMS Model Grid (Estimate)'
    });
  }

  // Evaluate primary reading hierarchy (Official CPCB > OpenAQ > Satellite/Model Estimate)
  const freshCpcb = cpcbStations.find(
    (s) => s.aqi !== null && evaluateStationFreshness(s.lastReportedAt).freshness === 'fresh'
  );
  const freshOpenAq = openAqStations.find(
    (s) => s.aqi !== null && evaluateStationFreshness(s.lastReportedAt).freshness === 'fresh'
  );
  const anyPhysical = cpcbStations[0] || openAqStations[0] || null;

  /** @type {import('../src/types').ProviderReading[]} */
  const providerReadings = [];

  if (cpcbStations[0]) {
    const st = cpcbStations[0];
    const stFresh = evaluateStationFreshness(st.lastReportedAt).freshness;
    providerReadings.push({
      provider: st.provider,
      networkTier: 'official-cpcb',
      reliability:
        stFresh !== 'fresh'
          ? 'STALE DATA'
          : (st.distanceKm ?? 999) <= 25
            ? 'VERIFIED STATION DATA'
            : 'NEARBY STATION DATA',
      aqi: st.aqi,
      aqiStandard: 'Indian CPCB NAQI',
      mainPollutant: st.mainPollutant || null,
      pm25: st.pm25,
      pm10: st.pm10,
      stationName: st.name,
      distanceKm: st.distanceKm,
      observedAt: st.lastReportedAt,
      isEstimate: false,
      methodologyNote:
        'Official CPCB/SPCB CAAQMS station reading calculated with Indian CPCB NAQI breakpoints.'
    });
  }

  if (openAqStations[0]) {
    const st = openAqStations[0];
    const stFresh = evaluateStationFreshness(st.lastReportedAt).freshness;
    providerReadings.push({
      provider: st.provider,
      networkTier: 'openaq-station',
      reliability:
        stFresh !== 'fresh'
          ? 'STALE DATA'
          : (st.distanceKm ?? 999) <= 25
            ? 'THIRD-PARTY STATION DATA'
            : 'NEARBY STATION DATA',
      aqi: st.aqi,
      aqiStandard: 'Indian CPCB NAQI',
      mainPollutant: st.mainPollutant || null,
      pm25: st.pm25,
      pm10: st.pm10,
      stationName: st.name,
      distanceKm: st.distanceKm,
      observedAt: st.lastReportedAt,
      isEstimate: false,
      methodologyNote:
        'Verified OpenAQ physical station concentration converted to Indian CPCB NAQI.'
    });
  }

  if (modelCpcb.aqi !== null) {
    providerReadings.push({
      provider: 'Open-Meteo CAMS Atmospheric Model (CPCB NAQI)',
      networkTier: 'satellite-model',
      reliability: 'SATELLITE/MODEL ESTIMATE',
      aqi: modelCpcb.aqi,
      aqiStandard: 'Indian CPCB NAQI',
      mainPollutant: modelCpcb.mainPollutant,
      pm25: modelPm25,
      pm10: modelPm10,
      stationName: `${name} Grid Cell (${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E)`,
      distanceKm: 0,
      observedAt: curAq.time ? new Date(curAq.time).toISOString() : fetchedAt,
      isEstimate: true,
      methodologyNote:
        'CAMS satellite-assimilated 11 km atmospheric model concentrations converted to Indian CPCB NAQI. Not a physical ground station.'
    });
  }

  if (usAqi !== null) {
    providerReadings.push({
      provider: 'Open-Meteo CAMS Atmospheric Model (Raw US EPA Scale)',
      networkTier: 'satellite-model',
      reliability: 'SATELLITE/MODEL ESTIMATE',
      aqi: usAqi,
      aqiStandard: 'US EPA AQI',
      mainPollutant: 'PM2.5 / O3 (US NowCast)',
      pm25: modelPm25,
      pm10: modelPm10,
      stationName: `${name} Grid Cell (${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E)`,
      distanceKm: 0,
      observedAt: curAq.time ? new Date(curAq.time).toISOString() : fetchedAt,
      isEstimate: true,
      methodologyNote:
        'Separate US EPA AQI scale (0-500). Uses stricter PM2.5 breakpoints than Indian CPCB NAQI; do not apply CPCB category labels to this number.'
    });
  }

  const primaryPhysical = freshCpcb || freshOpenAq || null;
  const directStationAvailable = Boolean(
    primaryPhysical && (primaryPhysical.distanceKm ?? 999) <= 25
  );

  /** @type {import('../src/types').ReliabilityStatus} */
  let reliability = 'DATA UNAVAILABLE';
  let primaryProvider = 'Unavailable';
  let aqi = null;
  let mainPollutant = null;
  let pm25 = modelPm25;
  let pm10 = modelPm10;
  let no2 = modelNo2;
  let o3 = modelO3;
  let so2 = modelSo2;
  let co = modelCo;
  let observedAt = curAq.time
    ? new Date(curAq.time).toISOString()
    : curWx.time
      ? new Date(curWx.time).toISOString()
      : fetchedAt;

  if (freshCpcb) {
    reliability =
      (freshCpcb.distanceKm ?? 999) <= 25 ? 'VERIFIED STATION DATA' : 'NEARBY STATION DATA';
    primaryProvider = freshCpcb.provider;
    aqi = freshCpcb.aqi;
    mainPollutant = freshCpcb.mainPollutant;
    pm25 = freshCpcb.pm25 ?? modelPm25;
    pm10 = freshCpcb.pm10 ?? modelPm10;
    no2 = freshCpcb.no2 ?? modelNo2;
    o3 = freshCpcb.o3 ?? modelO3;
    so2 = freshCpcb.so2 ?? modelSo2;
    co = freshCpcb.co ?? modelCo;
    observedAt = freshCpcb.lastReportedAt || observedAt;
  } else if (freshOpenAq) {
    reliability =
      (freshOpenAq.distanceKm ?? 999) <= 25 ? 'THIRD-PARTY STATION DATA' : 'NEARBY STATION DATA';
    primaryProvider = freshOpenAq.provider;
    aqi = freshOpenAq.aqi;
    mainPollutant = freshOpenAq.mainPollutant;
    pm25 = freshOpenAq.pm25 ?? modelPm25;
    pm10 = freshOpenAq.pm10 ?? modelPm10;
    no2 = freshOpenAq.no2 ?? modelNo2;
    o3 = freshOpenAq.o3 ?? modelO3;
    so2 = freshOpenAq.so2 ?? modelSo2;
    co = freshOpenAq.co ?? modelCo;
    observedAt = freshOpenAq.lastReportedAt || observedAt;
  } else if (modelCpcb.aqi !== null) {
    reliability = 'SATELLITE/MODEL ESTIMATE';
    primaryProvider = 'Open-Meteo CAMS Atmospheric Model (Indian CPCB NAQI)';
    aqi = modelCpcb.aqi;
    mainPollutant = modelCpcb.mainPollutant;
  } else if (anyPhysical) {
    reliability = 'STALE DATA';
    primaryProvider = anyPhysical.provider;
  }

  const nearestStationName = anyPhysical ? anyPhysical.name : nearestHub.name;
  const nearestStationDistanceKm = anyPhysical ? anyPhysical.distanceKm : nearestHub.distanceKm;

  let stationCoverageNote = '';
  if (directStationAvailable && primaryPhysical) {
    stationCoverageNote = `Direct physical monitoring station: ${primaryPhysical.name} (${primaryPhysical.distanceKm ?? 0} km away).`;
  } else if (primaryPhysical) {
    stationCoverageNote = `No physical monitoring station inside ${name}. Nearest physical station is ${primaryPhysical.name} (${primaryPhysical.distanceKm ?? '?'} km away) — nearby station data, not a direct locality sensor.`;
  } else {
    stationCoverageNote = `No active CPCB/OpenAQ ground station detected inside ${name}. Nearest known CPCB/SPCB network hub is ${nearestHub.name} (~${nearestHub.distanceKm} km away). Pollutant values below are satellite/model grid estimates (CAMS), NOT a direct ground measurement.`;
  }

  const payload = {
    cityId,
    cityName: name,
    source: aqi !== null ? 'live' : 'unavailable',
    provider: primaryProvider,
    reliability,
    aqiStandard: 'Indian CPCB NAQI',
    mainPollutant,
    aqi,
    usAqi,
    pm25,
    pm10,
    no2,
    o3,
    so2,
    co,
    temp,
    humidity,
    visibilityMeters,
    weatherCode,
    observedAt,
    fetchedAt,
    directStationAvailable,
    nearestStationName,
    nearestStationDistanceKm,
    stationCoverageNote,
    providerReadings,
    hourly,
    stations
  };

  telemetryCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, payload });
  // Best-effort snapshot persistence in DynamoDB when configured.
  recordAqiSnapshot(payload).catch(() => null);
  return payload;
}

/**
 * Route requests under `/api/winter*`.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ ip?: string }} [options]
 * @returns {Promise<boolean>}
 */
export async function handleWinterApi(req, res, options = {}) {
  const fullUrl = req.url || '/';
  const [pathname, queryStr = ''] = fullUrl.split('?');

  if (!pathname.startsWith('/api/winter')) {
    return false;
  }

  const rate =
    req.method === 'POST'
      ? consumeRateLimit(options.ip || 'unknown')
      : consumeWinterRateLimit(options.ip || 'unknown');
  if (!rate.allowed) {
    sendJson(res, 429, { ok: false, error: 'Too many requests. Please wait a moment.' });
    return true;
  }

  const params = new URLSearchParams(queryStr);

  if (pathname === '/api/winter/locations' && req.method === 'GET') {
    const query = params.get('q') || '';
    const state = params.get('state') || '';
    const district = params.get('district') || '';
    const result = await geocodeIndiaLocation({ query, state, district });
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === '/api/winter/reverse' && req.method === 'GET') {
    const lat = Number(params.get('lat'));
    const lon = Number(params.get('lon'));
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      sendJson(res, 400, { ok: false, error: 'Invalid geographic coordinates.' });
      return true;
    }
    const result = await reverseGeocodeCoords(lat, lon);
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === '/api/winter/aws-status' && req.method === 'GET') {
    sendJson(res, 200, getAwsIntegrationStatus());
    return true;
  }

  if (pathname === '/api/winter/history' && req.method === 'GET') {
    const cityId = (params.get('cityId') || 'delhi').slice(0, 40);
    const history = await getCityAqiHistory(cityId);
    sendJson(res, 200, history);
    return true;
  }

  if (pathname === '/api/winter/preferences') {
    if (req.method === 'GET') {
      const subscriberId = (params.get('subscriberId') || 'default-family').slice(0, 80);
      const result = await loadPreferencesFromAws(subscriberId);
      sendJson(res, 200, result);
      return true;
    }
    if (req.method === 'POST') {
      const parsed = await readJsonBody(req);
      if (!parsed.ok) {
        sendJson(res, parsed.status, { ok: false, error: parsed.error });
        return true;
      }
      const subscriberId = String(parsed.body?.subscriberId || 'default-family').slice(0, 80);
      const prefs = parsed.body?.preferences || {};
      const saved = await savePreferencesToAws(subscriberId, prefs);
      sendJson(res, 200, saved);
      return true;
    }
    sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    return true;
  }

  if (pathname === '/api/winter/alerts' && req.method === 'POST') {
    const parsed = await readJsonBody(req);
    if (!parsed.ok) {
      sendJson(res, parsed.status, { ok: false, error: parsed.error });
      return true;
    }
    const result = await publishAlertToAws(parsed.body || {});
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === '/api/winter/reports' && req.method === 'POST') {
    const parsed = await readJsonBody(req);
    if (!parsed.ok) {
      sendJson(res, parsed.status, { ok: false, error: parsed.error });
      return true;
    }
    const result = await archiveReportToAws(parsed.body || {});
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === '/api/winter' && req.method === 'GET') {
    const cityId = (params.get('cityId') || 'delhi').slice(0, 40);
    const catalogMatch = ALL_INDIAN_CITIES.find((c) => c.id === cityId) || ALL_INDIAN_CITIES[0];
    const lat = Number.isFinite(Number(params.get('lat')))
      ? Number(params.get('lat'))
      : catalogMatch.lat;
    const lon = Number.isFinite(Number(params.get('lon')))
      ? Number(params.get('lon'))
      : catalogMatch.lon;
    const name = (params.get('name') || catalogMatch.name).slice(0, 80);

    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      sendJson(res, 400, { ok: false, error: 'Invalid geographic coordinates.' });
      return true;
    }

    const bundle = await fetchLiveCityBundle({ cityId, name, lat, lon });
    sendJson(res, 200, bundle);
    return true;
  }

  sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  return true;
}
