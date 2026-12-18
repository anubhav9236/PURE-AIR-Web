/**
 * Clear Air Window: multi-station comparison, distance calculation, and
 * strict staleness / reliability gating.
 *
 * Safety rule: Never report an area as safe when readings are stale (> 3 hours),
 * missing, or numerically invalid.
 */

import { calculateCpcbAqi, getCpcbAqiCategory } from '../telemetry/cpcbAqi.js';
import { translatePhrase } from '../../i18n/phrases.js';

const EARTH_RADIUS_KM = 6371;
const STALE_THRESHOLD_MINUTES = 180;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Return a sorted copy without mutating the source array or requiring ES2023 lib.
 * @template T
 * @param {T[]} list
 * @param {(a: T, b: T) => number} compareFn
 * @returns {T[]}
 */
function sortedCopy(list, compareFn) {
  const copy = [...list];
  Reflect.apply(Array.prototype.sort, copy, [compareFn]);
  return copy;
}

/**
 * Great-circle Haversine distance between two coordinates in km.
 *
 * @param {number} lat1
 * @param {number} lon1
 * @param {number} lat2
 * @param {number} lon2
 * @returns {number}
 */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((EARTH_RADIUS_KM * c).toFixed(1));
}

/**
 * Evaluate reporting freshness from an ISO timestamp.
 *
 * @param {string|null|undefined} isoTimestamp
 * @param {number} [nowMs]
 * @returns {{ ageMinutes: number|null, freshness: 'fresh' | 'stale' | 'missing' }}
 */
export function evaluateStationFreshness(isoTimestamp, nowMs = Date.now()) {
  if (typeof isoTimestamp !== 'string' || !isoTimestamp.trim()) {
    return { ageMinutes: null, freshness: 'missing' };
  }
  const parsed = Date.parse(isoTimestamp);
  if (!Number.isFinite(parsed)) {
    return { ageMinutes: null, freshness: 'missing' };
  }
  const ageMinutes = Math.max(0, Math.round((nowMs - parsed) / 60000));
  return {
    ageMinutes,
    freshness: ageMinutes <= STALE_THRESHOLD_MINUTES ? 'fresh' : 'stale'
  };
}

/**
 * Compare nearby monitoring stations and identify whether any station
 * verifies a genuine "Clear Air Window".
 *
 * @param {object} params
 * @param {import('../../types').CityRecord} params.city
 * @param {Array<Record<string, any>>} params.stations
 * @param {number} [params.nowMs]
 * @param {import('../../types').Language} [params.lang]
 * @returns {import('../../types').StationComparisonResult}
 */
export function compareNearbyStations({ city, stations = [], nowMs = Date.now(), lang = 'en' }) {
  const normalized = (Array.isArray(stations) ? stations : []).map((station, idx) => {
    const lat = Number(station.lat);
    const lon = Number(station.lon);
    const distanceKm = Number.isFinite(Number(station.distanceKm))
      ? Number(Number(station.distanceKm).toFixed(1))
      : Number.isFinite(lat) && Number.isFinite(lon)
        ? haversineKm(city.lat, city.lon, lat, lon)
        : null;

    const pm25Raw = station.pm25;
    const pm25 =
      pm25Raw !== null && pm25Raw !== undefined && Number.isFinite(Number(pm25Raw))
        ? Number(pm25Raw)
        : null;
    const pm10Raw = station.pm10;
    const pm10 =
      pm10Raw !== null && pm10Raw !== undefined && Number.isFinite(Number(pm10Raw))
        ? Number(pm10Raw)
        : null;

    const hasValidPm25 = pm25 !== null && pm25 >= 0 && pm25 <= 1500;
    const hasValidPm10 = pm10 !== null && pm10 >= 0 && pm10 <= 2000;
    const cpcbCalc =
      hasValidPm25 || hasValidPm10
        ? calculateCpcbAqi({
            pm25: hasValidPm25 ? pm25 : null,
            pm10: hasValidPm10 ? pm10 : null
          })
        : { aqi: null };
    const aqi =
      cpcbCalc.aqi !== null
        ? cpcbCalc.aqi
        : Number.isFinite(Number(station.aqi)) && Number(station.aqi) >= 0
          ? Math.round(Number(station.aqi))
          : null;

    const { ageMinutes, freshness } = evaluateStationFreshness(station.lastReportedAt, nowMs);

    /** @type {'fresh' | 'stale' | 'missing' | 'unreliable'} */
    let status = freshness;
    if (aqi === null || (!hasValidPm25 && !hasValidPm10)) {
      status = freshness === 'missing' ? 'missing' : 'unreliable';
    }

    const safeToTrust = status === 'fresh' && aqi !== null;
    const category = aqi !== null ? getCpcbAqiCategory(aqi, lang) : null;

    return {
      id: String(station.id || `station-${idx + 1}`),
      name: String(station.name || `Station ${idx + 1}`),
      lat: Number.isFinite(lat) ? lat : null,
      lon: Number.isFinite(lon) ? lon : null,
      distanceKm,
      aqi,
      pm25,
      pm10,
      lastReportedAt: station.lastReportedAt || null,
      ageMinutes,
      status,
      safeToTrust,
      categoryLabel: category ? category.label : translatePhrase('Unavailable', lang),
      provider: String(station.provider || 'Monitoring feed')
    };
  });

  const sortedStations = sortedCopy(normalized, (a, b) => {
    const da = a.distanceKm ?? Number.POSITIVE_INFINITY;
    const db = b.distanceKm ?? Number.POSITIVE_INFINITY;
    return da - db;
  });

  const trustedStations = sortedStations.filter((s) => s.safeToTrust);
  const staleOrInvalidCount = sortedStations.filter((s) => !s.safeToTrust).length;
  const cleanestTrusted =
    trustedStations.length > 0
      ? sortedCopy(trustedStations, (a, b) => (a.aqi ?? 999) - (b.aqi ?? 999))[0]
      : null;

  const hasSafeArea = Boolean(
    cleanestTrusted && cleanestTrusted.aqi !== null && cleanestTrusted.aqi <= 100
  );

  let summary = '';
  if (normalized.length === 0) {
    summary =
      lang === 'hi'
        ? 'पास के किसी भी मॉनिटरिंग स्टेशन का लाइव डेटा उपलब्ध नहीं है। पुराने या अनुपलब्ध डेटा के आधार पर क्षेत्र को सुरक्षित नहीं माना जा सकता।'
        : 'No nearby monitoring station readings are currently available. Safety cannot be confirmed without fresh measurements.';
  } else if (trustedStations.length === 0) {
    summary =
      lang === 'hi'
        ? 'सभी नज़दीकी स्टेशनों का डेटा पुराना (>3 घंटे), अधूरा या अनुपलब्ध है। पुराने डेटा के आधार पर सुरक्षित हवा का दावा नहीं किया जा सकता।'
        : 'All nearby station readings are stale (>3h), missing, or unreliable. PureAir Life never marks an area safe from outdated readings.';
  } else if (hasSafeArea && cleanestTrusted) {
    summary =
      lang === 'hi'
        ? `ताज़ा डेटा के अनुसार सबसे स्वच्छ नज़दीकी स्टेशन ${cleanestTrusted.name} (${cleanestTrusted.distanceKm ?? '?'} किमी) है — AQI ${cleanestTrusted.aqi}।`
        : `Cleanest fresh nearby station: ${cleanestTrusted.name} (${cleanestTrusted.distanceKm ?? '?'} km away) reporting AQI ${cleanestTrusted.aqi}.`;
  } else if (cleanestTrusted) {
    summary =
      lang === 'hi'
        ? `ताज़ा नज़दीकी स्टेशनों में भी प्रदूषण बढ़ा हुआ है (न्यूनतम AQI ${cleanestTrusted.aqi} — ${cleanestTrusted.name})। बाहर निकलते समय सावधानी रखें।`
        : `Fresh nearby stations still show elevated pollution (lowest AQI ${cleanestTrusted.aqi} at ${cleanestTrusted.name}). Exercise outdoor caution.`;
  }

  return {
    stations: sortedStations,
    trustedCount: trustedStations.length,
    staleOrInvalidCount,
    cleanestTrustedStation: cleanestTrusted,
    hasSafeArea,
    summary
  };
}
