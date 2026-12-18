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
import { INDIA_STATES_AND_UTS } from '../src/services/indiaLocations.js';
import { calculateAQIFromPM25 } from '../src/services/telemetry/aqi.js';
import { haversineKm } from '../src/services/winter/stationComparison.js';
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
      return results.map((loc) => ({
        id: `openaq-${loc.id}`,
        name: loc.name || loc.locality || `OpenAQ #${loc.id}`,
        lat: loc.coordinates?.latitude,
        lon: loc.coordinates?.longitude,
        distanceKm: Number.isFinite(loc.distance) ? Number((loc.distance / 1000).toFixed(1)) : null,
        pm25: loc.sensors?.find((s) => s.parameter?.name === 'pm25')?.latest?.value ?? null,
        pm10: loc.sensors?.find((s) => s.parameter?.name === 'pm10')?.latest?.value ?? null,
        lastReportedAt: loc.datetimeLast?.utc || null,
        provider: 'OpenAQ v3 Physical Station'
      }));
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

  const [aqData, weatherData, multiData, openAqStations] = await Promise.all([
    fetchJsonWithTimeout(aqUrl),
    fetchJsonWithTimeout(weatherUrl),
    multiStationUrl ? fetchJsonWithTimeout(multiStationUrl) : Promise.resolve(null),
    fetchOpenAqStations(lat, lon)
  ]);

  const fetchedAt = new Date().toISOString();

  if (!aqData?.current && !weatherData?.current) {
    return {
      cityId,
      cityName: name,
      source: 'unavailable',
      provider: 'Open-Meteo',
      aqi: null,
      pm25: null,
      pm10: null,
      no2: null,
      temp: null,
      humidity: null,
      visibilityMeters: null,
      weatherCode: null,
      observedAt: null,
      fetchedAt,
      hourly: [],
      stations: openAqStations,
      error: 'Live air quality and weather services are currently unreachable.'
    };
  }

  const curAq = aqData?.current || {};
  const curWx = weatherData?.current || {};
  const pm25 = Number.isFinite(Number(curAq.pm2_5)) ? Number(Number(curAq.pm2_5).toFixed(1)) : null;
  const pm10 = Number.isFinite(Number(curAq.pm10)) ? Number(Number(curAq.pm10).toFixed(1)) : null;
  const no2 = Number.isFinite(Number(curAq.nitrogen_dioxide))
    ? Number(Number(curAq.nitrogen_dioxide).toFixed(1))
    : null;
  const o3 = Number.isFinite(Number(curAq.ozone)) ? Number(Number(curAq.ozone).toFixed(1)) : null;
  const so2 = Number.isFinite(Number(curAq.sulphur_dioxide))
    ? Number(Number(curAq.sulphur_dioxide).toFixed(1))
    : null;
  const co = Number.isFinite(Number(curAq.carbon_monoxide))
    ? Number(Number(curAq.carbon_monoxide).toFixed(1))
    : null;
  const aqi =
    pm25 !== null
      ? calculateAQIFromPM25(pm25)
      : Number.isFinite(Number(curAq.us_aqi))
        ? Math.round(Number(curAq.us_aqi))
        : null;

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
  const aqUs = Array.isArray(aqData?.hourly?.us_aqi) ? aqData.hourly.us_aqi : [];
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
        ? calculateAQIFromPM25(hPm25)
        : Number.isFinite(Number(aqUs[idx]))
          ? Math.round(Number(aqUs[idx]))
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

  // Build station comparison list: OpenAQ physical stations first, then Open-Meteo regional grid.
  const stations = [...openAqStations];
  const multiList = Array.isArray(multiData) ? multiData : multiData ? [multiData] : [];
  const regionalTargets = [
    { id: cityId, name: `${name} (Local Grid)`, lat, lon, distanceKm: 0 },
    ...nearby
  ];

  for (const [idx, target] of regionalTargets.entries()) {
    const entry = idx === 0 ? aqData : multiList[idx];
    const c = entry?.current;
    if (!c) continue;
    const sPm25 = Number.isFinite(Number(c.pm2_5)) ? Number(Number(c.pm2_5).toFixed(1)) : null;
    stations.push({
      id: `om-${target.id}`,
      name: target.name,
      lat: target.lat,
      lon: target.lon,
      distanceKm: target.distanceKm,
      pm25: sPm25,
      pm10: Number.isFinite(Number(c.pm10)) ? Number(Number(c.pm10).toFixed(1)) : null,
      aqi: sPm25 !== null ? calculateAQIFromPM25(sPm25) : null,
      lastReportedAt: c.time ? new Date(c.time).toISOString() : fetchedAt,
      provider: 'Open-Meteo CAMS Regional Grid'
    });
  }

  const nearestPhysical = openAqStations[0] || null;
  const nearestPoint = stations[0] || null;
  const nearestStationName = nearestPhysical?.name || nearestPoint?.name || `${name} Regional Grid`;
  const nearestStationDistanceKm = nearestPhysical?.distanceKm ?? nearestPoint?.distanceKm ?? 0;
  const stationCoverageNote = nearestPhysical
    ? `Physical ground station (${nearestPhysical.name}) located ${nearestPhysical.distanceKm ?? '?'} km away.`
    : 'No unauthenticated physical CPCB/OpenAQ ground station feed configured; showing live Open-Meteo CAMS regional atmospheric grid for exact coordinates plus surrounding monitoring hubs.';

  const observedAt = curAq.time
    ? new Date(curAq.time).toISOString()
    : curWx.time
      ? new Date(curWx.time).toISOString()
      : fetchedAt;

  const payload = {
    cityId,
    cityName: name,
    source: 'live',
    provider:
      openAqStations.length > 0 ? 'OpenAQ v3 + Open-Meteo CAMS' : 'Open-Meteo CAMS Air & Weather',
    aqi,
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
    nearestStationName,
    nearestStationDistanceKm,
    stationCoverageNote,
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
