/**
 * All-India dynamic geocoding & reverse geocoding handler.
 *
 * Respects OpenStreetMap Nominatim usage policy:
 *  - Descriptive User-Agent header
 *  - Strict 1,050 ms minimum spacing between outbound Nominatim calls
 *  - 15-minute server-side in-memory cache
 *  - Falls back to Open-Meteo Geocoding (countryCode=IN) and local 28-State/8-UT index
 */

import { INDIA_STATES_AND_UTS } from '../src/services/indiaLocations.js';
import { ALL_INDIAN_CITIES } from '../src/services/telemetry/cityCatalogue.js';

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const OPEN_METEO_GEO_BASE = 'https://geocoding-api.open-meteo.com/v1/search';
const USER_AGENT = 'PureAirLife/1.0 (https://pureairweb-nine.vercel.app; contact=pureairlife)';
const GEO_CACHE_TTL_MS = 15 * 60_000;
const NOMINATIM_MIN_GAP_MS = 1050;
const FETCH_TIMEOUT_MS = 6500;

/** @type {Map<string, { expiresAt: number, data: any }>} */
const geoCache = new Map();
let lastNominatimCallMs = 0;

function trimCache() {
  if (geoCache.size <= 300) return;
  const firstKey = geoCache.keys().next().value;
  if (firstKey) geoCache.delete(firstKey);
}

async function fetchWithTimeout(url, headers = {}) {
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

async function queryNominatim(pathAndQuery) {
  const now = Date.now();
  const wait = NOMINATIM_MIN_GAP_MS - (now - lastNominatimCallMs);
  if (wait > 0) {
    // Do not sleep over 1.2s; if busy, skip directly to Open-Meteo fallback so search stays snappy.
    if (wait > 1100) return null;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  lastNominatimCallMs = Date.now();
  return fetchWithTimeout(`${NOMINATIM_BASE}${pathAndQuery}`, {
    'User-Agent': USER_AGENT,
    'Accept-Language': 'en'
  });
}

function normalizeNominatimItem(item) {
  const addr = item?.address || {};
  const locality =
    addr.suburb ||
    addr.neighbourhood ||
    addr.hamlet ||
    addr.village ||
    addr.town ||
    addr.city_district ||
    '';
  const city = addr.city || addr.town || addr.village || addr.municipality || item.name || '';
  const district = addr.state_district || addr.county || '';
  const state = addr.state || addr.region || 'India';
  const name =
    locality && city && locality.toLowerCase() !== city.toLowerCase()
      ? `${locality}, ${city}`
      : item.name || city || locality || district || state;

  return {
    id: `nom-${item.place_id}`,
    name,
    nameHi: item?.namedetails?.['name:hi'] || undefined,
    displayName: item.display_name || `${name}, ${state}`,
    state,
    district,
    city,
    locality,
    type: item.addresstype || item.type || 'place',
    lat: Number(item.lat),
    lon: Number(item.lon),
    source: 'OpenStreetMap Nominatim'
  };
}

function normalizeOpenMeteoItem(item) {
  return {
    id: `omgeo-${item.id}`,
    name: item.name,
    displayName: [item.name, item.admin2, item.admin1, 'India'].filter(Boolean).join(', '),
    state: item.admin1 || 'India',
    district: item.admin2 || '',
    city: item.name,
    locality: item.admin3 || '',
    type: item.feature_code || 'place',
    lat: Number(item.latitude),
    lon: Number(item.longitude),
    source: 'Open-Meteo Geocoding'
  };
}

function scoreMatch(item, qLower) {
  const nameLower = String(item?.name || '').toLowerCase();
  if (!qLower) return 0;
  if (nameLower === qLower) return 4;
  if (nameLower.startsWith(qLower)) return 3;
  const firstToken = qLower.split(',')[0].trim();
  if (firstToken && (nameLower === firstToken || nameLower.startsWith(firstToken))) return 2;
  if (nameLower.includes(qLower)) return 1;
  return 0;
}

function fallbackLocalDirectorySearch(query, stateFilter = '') {
  const q = query.toLowerCase();
  const sf = stateFilter.toLowerCase();
  /** @type {Array<Record<string, any>>} */
  const matches = [];

  for (const stateObj of INDIA_STATES_AND_UTS) {
    if (sf && !stateObj.name.toLowerCase().includes(sf)) continue;
    for (const loc of stateObj.locations) {
      const hay = `${loc.name} ${loc.district} ${stateObj.name}`.toLowerCase();
      if (hay.includes(q)) {
        matches.push({
          id: `dir-${stateObj.code}-${loc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          name: loc.name,
          nameHi: loc.nameHi || undefined,
          displayName: `${loc.name}, ${loc.district}, ${stateObj.name}, India`,
          state: stateObj.name,
          district: loc.district,
          city: loc.name,
          locality: '',
          type: 'directory',
          lat: loc.lat,
          lon: loc.lon,
          source: 'PureAir India Directory'
        });
      }
    }
  }

  for (const c of ALL_INDIAN_CITIES) {
    if (sf && !c.state.toLowerCase().includes(sf)) continue;
    if (`${c.name} ${c.state}`.toLowerCase().includes(q)) {
      matches.push({
        id: c.id,
        name: c.name,
        displayName: `${c.name}, ${c.state}, India`,
        state: c.state,
        district: '',
        city: c.name,
        locality: '',
        type: 'city',
        lat: c.lat,
        lon: c.lon,
        source: 'PureAir Reference Catalogue'
      });
    }
  }

  const seen = new Set();
  return matches
    .filter((item) => {
      const key = `${item.name.toLowerCase()}:${item.state.toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .toSorted((a, b) => scoreMatch(b, q) - scoreMatch(a, q))
    .slice(0, 8);
}

function stripControlChars(value) {
  let out = '';
  for (const ch of String(value || '')) {
    const code = ch.charCodeAt(0);
    out += code < 32 || code === 127 ? ' ' : ch;
  }
  return out;
}

function mergeUniqueResults(primary, secondary, query = '') {
  const out = [];
  const seen = new Set();
  for (const item of [...primary, ...secondary]) {
    if (!item || !item.name) continue;
    const key = `${item.name.toLowerCase()}:${String(item.state || '').toLowerCase()}:${Number(item.lat).toFixed(2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  const qLower = String(query || '')
    .trim()
    .toLowerCase();
  return out.toSorted((a, b) => scoreMatch(b, qLower) - scoreMatch(a, qLower)).slice(0, 10);
}

/**
 * Search any Indian state, district, city, town, village, or locality.
 *
 * @param {{ query: string, state?: string, district?: string }} params
 */
export async function geocodeIndiaLocation({ query, state = '', district = '' }) {
  const cleanQ = stripControlChars(query).trim().slice(0, 100);
  if (cleanQ.length < 2) {
    return { ok: true, results: [], provider: 'none' };
  }

  const scopedQuery = [cleanQ, district, state].filter(Boolean).join(', ');
  const cacheKey = `q:${scopedQuery.toLowerCase()}`;
  const now = Date.now();
  const cached = geoCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const localHits = fallbackLocalDirectorySearch(cleanQ, state);

  // 1. Try OpenStreetMap Nominatim (with namedetails=1 for Hindi & English names)
  const nomUrl =
    `/search?q=${encodeURIComponent(scopedQuery)}` +
    `&countrycodes=in&format=jsonv2&addressdetails=1&namedetails=1&limit=8`;
  const nomRaw = await queryNominatim(nomUrl);
  if (Array.isArray(nomRaw) && nomRaw.length > 0) {
    const nomResults = nomRaw
      .map((item) => normalizeNominatimItem(item))
      .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
    const combined = mergeUniqueResults(localHits, nomResults, cleanQ);
    if (combined.length > 0) {
      const payload = {
        ok: true,
        results: combined,
        provider:
          localHits.length > 0
            ? 'OpenStreetMap Nominatim + India Directory'
            : 'OpenStreetMap Nominatim'
      };
      geoCache.set(cacheKey, { expiresAt: now + GEO_CACHE_TTL_MS, data: payload });
      trimCache();
      return payload;
    }
  }

  // 2. Fallback to Open-Meteo Geocoding API (countryCode=IN)
  const omUrl = `${OPEN_METEO_GEO_BASE}?name=${encodeURIComponent(cleanQ)}&count=8&language=en&format=json&countryCode=IN`;
  const omRaw = await fetchWithTimeout(omUrl);
  if (Array.isArray(omRaw?.results) && omRaw.results.length > 0) {
    const omResults = omRaw.results
      .map((item) => normalizeOpenMeteoItem(item))
      .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
    const combined = mergeUniqueResults(localHits, omResults, cleanQ);
    if (combined.length > 0) {
      const payload = {
        ok: true,
        results: combined,
        provider:
          localHits.length > 0 ? 'Open-Meteo Geocoding + India Directory' : 'Open-Meteo Geocoding'
      };
      geoCache.set(cacheKey, { expiresAt: now + GEO_CACHE_TTL_MS, data: payload });
      trimCache();
      return payload;
    }
  }

  // 3. Local 28-State / 8-UT directory fallback (includes blocks/villages like Khudlapur)
  const rankedLocal = mergeUniqueResults(localHits, [], cleanQ);
  return {
    ok: true,
    results: rankedLocal,
    provider: rankedLocal.length > 0 ? 'PureAir India Directory' : 'none'
  };
}

/**
 * Reverse geocode coordinates inside India.
 *
 * @param {number} lat
 * @param {number} lon
 */
export async function reverseGeocodeCoords(lat, lon) {
  const cacheKey = `rev:${lat.toFixed(2)},${lon.toFixed(2)}`;
  const now = Date.now();
  const cached = geoCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const nomRaw = await queryNominatim(
    `/reverse?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}&format=jsonv2&addressdetails=1`
  );
  if (nomRaw && !nomRaw.error) {
    const normalized = normalizeNominatimItem(nomRaw);
    const payload = { ok: true, location: normalized };
    geoCache.set(cacheKey, { expiresAt: now + GEO_CACHE_TTL_MS, data: payload });
    trimCache();
    return payload;
  }

  return {
    ok: true,
    location: {
      id: `geo-${lat.toFixed(2)}-${lon.toFixed(2)}`,
      name: `Location (${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E)`,
      displayName: `${lat.toFixed(3)}, ${lon.toFixed(3)}, India`,
      state: 'India',
      district: '',
      city: '',
      locality: '',
      type: 'coordinates',
      lat,
      lon,
      source: 'Device GPS Coordinates'
    }
  };
}
