/**
 * Winter fog, visibility, and atmospheric moisture analysis.
 *
 * Strictly separates directly measured visibility (reported by a live
 * weather feed) from dew-point / humidity estimates.
 */

import { translatePhrase } from '../../i18n/phrases.js';

/** @type {Record<number, string>} */
const WMO_WEATHER_LABELS = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  80: 'Rain showers',
  95: 'Thunderstorm'
};

/**
 * Estimate dew point in degrees Celsius using the Magnus-Tetens formula.
 *
 * @param {number} tempC
 * @param {number} humidityPct
 * @returns {number|null}
 */
export function computeDewPointC(tempC, humidityPct) {
  const t = Number(tempC);
  const rh = Number(humidityPct);
  if (!Number.isFinite(t) || !Number.isFinite(rh) || rh <= 0 || rh > 100) {
    return null;
  }
  const a = 17.625;
  const b = 243.04;
  const gamma = Math.log(rh / 100) + (a * t) / (b + t);
  const dewPoint = (b * gamma) / (a - gamma);
  return Number(dewPoint.toFixed(1));
}

/**
 * Map a WMO weather code to a human-readable condition label.
 *
 * @param {number|null|undefined} code
 * @param {import('../../types').Language} [lang]
 * @returns {string}
 */
export function classifyWeatherCode(code, lang = 'en') {
  if (code === null || code === undefined || String(code).trim() === '') {
    return translatePhrase('Condition unavailable', lang);
  }
  const numeric = Number(code);
  if (!Number.isFinite(numeric)) {
    return translatePhrase('Condition unavailable', lang);
  }
  const label = WMO_WEATHER_LABELS[numeric] || `Weather code ${numeric}`;
  return translatePhrase(label, lang);
}

/**
 * Analyze fog risk and visibility from measured or reference weather inputs.
 *
 * @param {object} params
 * @param {number|null|undefined} params.temp
 * @param {number|null|undefined} params.humidity
 * @param {number|null|undefined} [params.visibilityMeters]
 * @param {number|null|undefined} [params.weatherCode]
 * @param {import('../../types').Language} [params.lang]
 * @returns {import('../../types').FogVisibilityReport}
 */
export function analyzeFogAndVisibility({
  temp,
  humidity,
  visibilityMeters = null,
  weatherCode = null,
  lang = 'en'
}) {
  const hasTemp = Number.isFinite(Number(temp));
  const hasHumidity = Number.isFinite(Number(humidity));
  const tempC = hasTemp ? Number(temp) : null;
  const humidityPct = hasHumidity ? Math.max(0, Math.min(100, Number(humidity))) : null;
  const dewPointC = hasTemp && hasHumidity ? computeDewPointC(tempC, humidityPct) : null;
  const dewSpread =
    tempC !== null && dewPointC !== null ? Number((tempC - dewPointC).toFixed(1)) : null;

  const rawVis =
    visibilityMeters === null || visibilityMeters === undefined ? NaN : Number(visibilityMeters);
  const visibilityMeasured = Number.isFinite(rawVis) && rawVis >= 0;
  const visibilityKm = visibilityMeasured ? Number((rawVis / 1000).toFixed(2)) : null;

  let fogRiskEn = 'Clear';
  /** @type {'measured' | 'estimated'} */
  let fogRiskSource = 'estimated';

  if (visibilityMeasured && visibilityKm !== null) {
    fogRiskSource = 'measured';
    if (visibilityKm < 0.2 || weatherCode === 45 || weatherCode === 48) {
      fogRiskEn = visibilityKm < 0.5 ? 'Dense Fog' : 'Moderate Fog';
    } else if (visibilityKm < 1.0) {
      fogRiskEn = 'Moderate Fog';
    } else if (visibilityKm < 4.0) {
      fogRiskEn = 'Mist / Haze';
    } else {
      fogRiskEn = 'Clear';
    }
  } else if (dewSpread !== null && humidityPct !== null) {
    fogRiskSource = 'estimated';
    if (humidityPct >= 90 && dewSpread <= 1.8) {
      fogRiskEn = 'Dense Fog';
    } else if (humidityPct >= 82 && dewSpread <= 3.0) {
      fogRiskEn = 'Moderate Fog';
    } else if (humidityPct >= 70 && dewSpread <= 5.5) {
      fogRiskEn = 'Mist / Haze';
    } else {
      fogRiskEn = 'Clear';
    }
  }

  const weatherCondition =
    weatherCode !== null && weatherCode !== undefined
      ? classifyWeatherCode(weatherCode, lang)
      : translatePhrase(fogRiskEn === 'Clear' ? 'Estimated atmospheric state' : fogRiskEn, lang);

  const summary = visibilityMeasured
    ? translatePhrase(`Measured visibility is ${visibilityKm} km (${fogRiskEn}).`, lang)
    : translatePhrase(
        'Direct visibility sensor unavailable; fog risk is estimated from temperature and humidity.',
        lang
      );

  return {
    visibilityKm,
    visibilityMeasured,
    temp: tempC,
    humidity: humidityPct,
    dewPointC,
    dewSpreadC: dewSpread,
    weatherCode: Number.isFinite(Number(weatherCode)) ? Number(weatherCode) : null,
    weatherCondition,
    fogRisk: translatePhrase(fogRiskEn, lang),
    fogRiskLevel: fogRiskEn,
    fogRiskSource,
    summary
  };
}
