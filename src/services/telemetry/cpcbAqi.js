/**
 * Official Indian Central Pollution Control Board (CPCB) National Air Quality
 * Index (NAQI) calculation & categorization.
 *
 * Strictly separated from US EPA AQI so the two incompatible scales and
 * category labels are never mixed or relabeled as each other.
 */

import { translatePhrase } from '../../i18n/phrases.js';

/**
 * CPCB breakpoint segments: [ConcLow, ConcHigh, AqiLow, AqiHigh].
 * Concentrations are in µg/m³ except CO which is in mg/m³.
 *
 * @type {Record<'pm25' | 'pm10' | 'no2' | 'o3' | 'co' | 'so2', Array<[number, number, number, number]>>}
 */
const CPCB_BREAKPOINTS = {
  pm25: [
    [0, 30, 0, 50],
    [30, 60, 51, 100],
    [60, 90, 101, 200],
    [90, 120, 201, 300],
    [120, 250, 301, 400],
    [250, 380, 401, 500]
  ],
  pm10: [
    [0, 50, 0, 50],
    [50, 100, 51, 100],
    [100, 250, 101, 200],
    [250, 350, 201, 300],
    [350, 430, 301, 400],
    [430, 510, 401, 500]
  ],
  no2: [
    [0, 40, 0, 50],
    [40, 80, 51, 100],
    [80, 180, 101, 200],
    [180, 280, 201, 300],
    [280, 400, 301, 400],
    [400, 520, 401, 500]
  ],
  o3: [
    [0, 50, 0, 50],
    [50, 100, 51, 100],
    [100, 168, 101, 200],
    [168, 208, 201, 300],
    [208, 748, 301, 400],
    [748, 900, 401, 500]
  ],
  co: [
    [0, 1.0, 0, 50],
    [1.0, 2.0, 51, 100],
    [2.0, 10.0, 101, 200],
    [10.0, 17.0, 201, 300],
    [17.0, 34.0, 301, 400],
    [34.0, 50.0, 401, 500]
  ],
  so2: [
    [0, 40, 0, 50],
    [40, 80, 51, 100],
    [80, 380, 101, 200],
    [380, 800, 201, 300],
    [800, 1600, 301, 400],
    [1600, 2400, 401, 500]
  ]
};

const POLLUTANT_LABELS = {
  pm25: 'PM2.5',
  pm10: 'PM10',
  no2: 'NO2',
  o3: 'O3',
  co: 'CO',
  so2: 'SO2'
};

/**
 * Compute official CPCB sub-index (0-500) for a single pollutant concentration.
 *
 * @param {'pm25' | 'pm10' | 'no2' | 'o3' | 'co' | 'so2'} pollutant
 * @param {number|null|undefined} concentration
 * @returns {number|null}
 */
export function calculateCpcbSubIndex(pollutant, concentration) {
  if (concentration === null || concentration === undefined) return null;
  const val = Number(concentration);
  if (!Number.isFinite(val) || val < 0) return null;
  const table = CPCB_BREAKPOINTS[pollutant];
  if (!table) return null;

  for (const [bLo, bHi, iLo, iHi] of table) {
    if (val <= bHi) {
      const span = bHi - bLo;
      if (span <= 0) return iLo;
      return Math.round(((iHi - iLo) / span) * (val - bLo) + iLo);
    }
  }
  return 500;
}

/**
 * Calculate overall Indian CPCB NAQI and identify the main (prominent) pollutant.
 * Note: Pass `coMgM3` in mg/m³ (or `coUgM3` in µg/m³ which is converted by / 1000).
 *
 * @param {object} pollutants
 * @param {number|null} [pollutants.pm25]
 * @param {number|null} [pollutants.pm10]
 * @param {number|null} [pollutants.no2]
 * @param {number|null} [pollutants.o3]
 * @param {number|null} [pollutants.so2]
 * @param {number|null} [pollutants.coUgM3]
 * @param {number|null} [pollutants.coMgM3]
 * @returns {{
 *   aqi: number|null,
 *   standard: 'Indian CPCB NAQI',
 *   mainPollutant: string|null,
 *   subIndices: Record<string, number>
 * }}
 */
export function calculateCpcbAqi({
  pm25 = null,
  pm10 = null,
  no2 = null,
  o3 = null,
  so2 = null,
  coUgM3 = null,
  coMgM3 = null
}) {
  const coMg =
    coMgM3 !== null && coMgM3 !== undefined && Number.isFinite(Number(coMgM3))
      ? Number(coMgM3)
      : coUgM3 !== null && coUgM3 !== undefined && Number.isFinite(Number(coUgM3))
        ? Number(coUgM3) / 1000
        : null;

  /** @type {Array<['pm25' | 'pm10' | 'no2' | 'o3' | 'co' | 'so2', number|null|undefined]>} */
  const inputs = [
    ['pm25', pm25],
    ['pm10', pm10],
    ['no2', no2],
    ['o3', o3],
    ['so2', so2],
    ['co', coMg]
  ];

  /** @type {Record<string, number>} */
  const subIndices = {};
  let maxAqi = -1;
  /** @type {string|null} */
  let mainPollutant = null;

  for (const [key, value] of inputs) {
    const sub = calculateCpcbSubIndex(key, value);
    if (sub === null) continue;
    const label = POLLUTANT_LABELS[key];
    subIndices[label] = sub;
    if (sub > maxAqi) {
      maxAqi = sub;
      mainPollutant = label;
    }
  }

  return {
    aqi: maxAqi >= 0 ? Math.min(500, maxAqi) : null,
    standard: 'Indian CPCB NAQI',
    mainPollutant,
    subIndices
  };
}

/**
 * Official Indian CPCB AQI category band:
 *   0-50: Good
 *   51-100: Satisfactory
 *   101-200: Moderate
 *   201-300: Poor
 *   301-400: Very Poor
 *   401-500: Severe
 *
 * @param {number|null|undefined} aqi
 * @param {import('../../types').Language} [lang]
 * @returns {import('../../types').AqiBand}
 */
export function getCpcbAqiCategory(aqi, lang = 'en') {
  const t = (text) => translatePhrase(text, lang);
  if (aqi === null || aqi === undefined || !Number.isFinite(Number(aqi))) {
    return {
      label: t('Data Unavailable'),
      color: '#64748b',
      badge: 'bg-slate-100 text-slate-800 border-slate-300',
      advice: t('Verified AQI data currently unavailable.')
    };
  }
  const val = Number(aqi);
  if (val <= 50) {
    return {
      label: t('Good'),
      color: '#10b981',
      badge: 'bg-emerald-50 text-emerald-900 border-emerald-200',
      advice: t('Minimal impact. Air quality is satisfactory for normal outdoor activity.')
    };
  }
  if (val <= 100) {
    return {
      label: t('Satisfactory'),
      color: '#84cc16',
      badge: 'bg-lime-50 text-lime-900 border-lime-200',
      advice: t('May cause minor breathing discomfort to sensitive people.')
    };
  }
  if (val <= 200) {
    return {
      label: t('Moderate'),
      color: '#f59e0b',
      badge: 'bg-amber-50 text-amber-900 border-amber-200',
      advice: t(
        'May cause breathing discomfort to people with lung disease, asthma, heart disease, children, and older adults.'
      )
    };
  }
  if (val <= 300) {
    return {
      label: t('Poor'),
      color: '#f97316',
      badge: 'bg-orange-50 text-orange-900 border-orange-200',
      advice: t(
        'May cause breathing discomfort to most people on prolonged exposure, and discomfort to people with heart disease.'
      )
    };
  }
  if (val <= 400) {
    return {
      label: t('Very Poor'),
      color: '#ef4444',
      badge: 'bg-rose-50 text-rose-900 border-rose-200',
      advice: t(
        'May cause respiratory illness on prolonged exposure. Limit heavy outdoor exertion.'
      )
    };
  }
  return {
    label: t('Severe'),
    color: '#7f1d1d',
    badge: 'bg-rose-100 text-rose-950 border-rose-300',
    advice: t(
      'Affects healthy people and seriously impacts those with existing diseases. Avoid outdoor physical activity.'
    )
  };
}
