/**
 * Smart Outdoor Activity Planner for Walking, Jogging, Cycling, and Outdoor Sports.
 *
 * Uses live hourly forecasts when available, and falls back transparently to the
 * city's diurnal inversion baseline while clearly stating provenance and health
 * disclaimers.
 */

import { generateDiurnalCurve } from '../telemetry/aqi.js';

const HEALTH_DISCLAIMER_EN =
  'Advisory only: stop immediately and consult a doctor if you experience breathlessness, wheezing, chest tightness, or dizziness. In dense fog, prioritise road visibility.';
const HEALTH_DISCLAIMER_HI =
  'केवल सलाह: सांस फूलने, घरघराहट, सीने में जकड़न या चक्कर आने पर तुरंत रुकें और डॉक्टर से सलाह लें। घने कोहरे में सड़क दृश्यता का ध्यान रखें।';

/**
 * Find the lowest-AQI contiguous window from live hourly forecast points.
 *
 * @param {import('../../types').WinterHourlyPoint[]} hourly
 * @param {string} fallbackWindow
 * @param {'en' | 'hi'} lang
 * @returns {{ bestWindow: string, windowSource: 'live' | 'reference' }}
 */
function findBestWindow(hourly, fallbackWindow, lang) {
  const valid = (Array.isArray(hourly) ? hourly : []).filter(
    (point) => Number.isFinite(Number(point.aqi)) && point.hourLabel
  );
  if (valid.length < 3) {
    return {
      bestWindow:
        fallbackWindow || (lang === 'hi' ? '13:00 - 15:30 (अनुमानित)' : '13:00 - 15:30 (baseline)'),
      windowSource: 'reference'
    };
  }

  let bestIdx = 0;
  let bestAvg = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= valid.length - 2; i += 1) {
    const avg = (Number(valid[i].aqi) + Number(valid[i + 1].aqi)) / 2;
    if (avg < bestAvg) {
      bestAvg = avg;
      bestIdx = i;
    }
  }

  const start = valid[bestIdx].hourLabel;
  const end = valid[Math.min(valid.length - 1, bestIdx + 2)].hourLabel;
  return {
    bestWindow: `${start} - ${end} (~AQI ${Math.round(bestAvg)})`,
    windowSource: 'live'
  };
}

/**
 * Build recommendations for walking, jogging, cycling, and outdoor sports.
 *
 * @param {object} params
 * @param {import('../../types').CityRecord} params.city
 * @param {import('../../types').LiveTelemetrySnapshot|null} [params.liveTelemetry]
 * @param {import('../../types').FogVisibilityReport} params.fogReport
 * @param {import('../../types').WinterSafetyScore} params.safetyScore
 * @param {import('../../types').Language} [params.lang]
 * @returns {import('../../types').ActivityRecommendation[]}
 */
export function buildOutdoorActivityPlan({
  city,
  liveTelemetry = null,
  fogReport,
  safetyScore,
  lang = 'en'
}) {
  const isLive = liveTelemetry?.source === 'live' && liveTelemetry.aqi !== null;
  const effectiveAqi = isLive ? Number(liveTelemetry.aqi) : city.aqi;
  const visibilityKm = fogReport.visibilityKm;
  const fogSevere =
    fogReport.fogRiskLevel === 'Dense Fog' || (visibilityKm !== null && visibilityKm < 0.5);
  const fogModerate =
    fogReport.fogRiskLevel === 'Moderate Fog' || (visibilityKm !== null && visibilityKm < 1.2);
  const tempC = fogReport.temp;

  const diurnal = generateDiurnalCurve(city.pm25, lang);
  const safeDiurnal = diurnal.filter((d) => d.isSafeWindow);
  const fallbackWindow =
    safeDiurnal.length >= 2
      ? `${safeDiurnal[0].hour} - ${safeDiurnal[safeDiurnal.length - 1].hour}`
      : city.safeWindow;

  const { bestWindow, windowSource } = findBestWindow(
    liveTelemetry?.hourly || [],
    fallbackWindow,
    lang
  );
  const disclaimer = lang === 'hi' ? HEALTH_DISCLAIMER_HI : HEALTH_DISCLAIMER_EN;

  const specs = [
    {
      id: /** @type {const} */ ('walking'),
      label: lang === 'hi' ? 'टहलना (Walking)' : 'Walking',
      aqiCaution: 120,
      aqiAvoid: 200,
      fogSensitive: false
    },
    {
      id: /** @type {const} */ ('jogging'),
      label: lang === 'hi' ? 'जॉगिंग / दौड़ (Jogging)' : 'Jogging',
      aqiCaution: 90,
      aqiAvoid: 150,
      fogSensitive: true
    },
    {
      id: /** @type {const} */ ('cycling'),
      label: lang === 'hi' ? 'साइकिल चलाना (Cycling)' : 'Cycling',
      aqiCaution: 95,
      aqiAvoid: 155,
      fogSensitive: true
    },
    {
      id: /** @type {const} */ ('sports'),
      label: lang === 'hi' ? 'आउटडोर खेल (Outdoor Sports)' : 'Outdoor Sports',
      aqiCaution: 100,
      aqiAvoid: 160,
      fogSensitive: true
    }
  ];

  return specs.map((spec) => {
    /** @type {'Recommended' | 'Caution' | 'Avoid Outdoors'} */
    let suitability = 'Recommended';
    /** @type {'emerald' | 'amber' | 'rose'} */
    let suitabilityTone = 'emerald';

    if (
      effectiveAqi >= spec.aqiAvoid ||
      (spec.fogSensitive && fogSevere) ||
      safetyScore.score < 35
    ) {
      suitability = 'Avoid Outdoors';
      suitabilityTone = 'rose';
    } else if (
      effectiveAqi >= spec.aqiCaution ||
      (spec.fogSensitive && fogModerate) ||
      safetyScore.score < 65
    ) {
      suitability = 'Caution';
      suitabilityTone = 'amber';
    }

    const risks = [];
    if (effectiveAqi >= spec.aqiAvoid) {
      risks.push(
        lang === 'hi'
          ? `AQI ${effectiveAqi} पर तेज़ सांस लेने से PM2.5 फेफड़ों में गहराई तक जा सकता है।`
          : `At AQI ${effectiveAqi}, elevated breathing rate increases deep-lung PM2.5 deposition.`
      );
    } else if (effectiveAqi >= spec.aqiCaution) {
      risks.push(
        lang === 'hi'
          ? `मध्यम-उच्च प्रदूषण (AQI ${effectiveAqi}) संवेदनशील लोगों के लिए थकान बढ़ा सकता है।`
          : `Moderate-to-elevated pollution (AQI ${effectiveAqi}) may irritate sensitive airways.`
      );
    }

    if (fogSevere || (spec.fogSensitive && fogModerate)) {
      risks.push(
        lang === 'hi'
          ? `कोहरे व कम दृश्यता (${fogReport.fogRisk}) से सड़क सुरक्षा और फिसलन का खतरा बढ़ता है।`
          : `Fog and reduced visibility (${fogReport.fogRisk}) heighten traffic and collision risk.`
      );
    }

    if (tempC !== null && tempC < 8) {
      risks.push(
        lang === 'hi'
          ? `ठंडी हवा (${tempC}°C) वायुमार्ग को संकुचित कर सकती है।`
          : `Cold air (${tempC}°C) can trigger airway constriction during exertion.`
      );
    }

    if (risks.length === 0) {
      risks.push(
        lang === 'hi'
          ? 'मुख्य मौसम और वायु गुणवत्ता संकेत अनुकूल सीमा में हैं।'
          : 'Air quality and weather signals are within manageable thresholds.'
      );
    }

    const precautions = [];
    if (suitability === 'Avoid Outdoors') {
      precautions.push(
        lang === 'hi'
          ? 'इनडोर स्ट्रेचिंग, योग या ट्रेडमिल/स्टेशनरी साइकिल चुनें।'
          : 'Shift this session indoors (yoga, mobility, or indoor cardio).'
      );
      precautions.push(
        lang === 'hi'
          ? 'जरूरी बाहर निकलने पर अच्छी फिट वाला N95/FFP2 मास्क पहनें।'
          : 'Wear a well-fitted N95/FFP2 mask if outdoor transit is unavoidable.'
      );
    } else if (suitability === 'Caution') {
      precautions.push(
        lang === 'hi'
          ? `तीव्रता कम रखें और केवल ${bestWindow} के बीच निकलें।`
          : `Reduce intensity/duration and restrict to ${bestWindow}.`
      );
      if (spec.id === 'cycling') {
        precautions.push(
          lang === 'hi'
            ? 'रिफ्लेक्टिव गियर, फ्रंट/रियर लाइट और आई-प्रोटेक्शन का उपयोग करें।'
            : 'Use front/rear lights, reflective vest, and wraparound eye protection.'
        );
      } else {
        precautions.push(
          lang === 'hi'
            ? 'मुख्य सड़कों से दूर पार्क या कम ट्रैफ़िक वाले रास्ते चुनें।'
            : 'Choose tree-lined parks away from arterial traffic corridors.'
        );
      }
    } else {
      precautions.push(
        lang === 'hi'
          ? `सबसे बेहतर समय: ${bestWindow}; हल्का वार्म-अप करें और हाइड्रेटेड रहें।`
          : `Best window: ${bestWindow}; warm up indoors first and stay hydrated.`
      );
    }

    return {
      id: spec.id,
      label: spec.label,
      suitability,
      suitabilityTone,
      bestWindow,
      windowSource,
      risks,
      precautions,
      disclaimer
    };
  });
}
