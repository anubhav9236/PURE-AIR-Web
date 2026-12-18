/**
 * Transparent Winter Safety Score (0 - 100).
 *
 * Combines air quality (AQI/PM2.5), measured or estimated visibility/fog risk,
 * cold-stress temperature, and humidity trapping. Every factor clearly tags
 * whether it came from a live measurement, a reference baseline, or an estimate.
 */

import { translatePhrase } from '../../i18n/phrases.js';

/**
 * Clamp a number to [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Score air quality on a 0-100 sub-scale from EPA AQI.
 * @param {number} aqi
 * @returns {number}
 */
function scoreAqiComponent(aqi) {
  if (!Number.isFinite(aqi) || aqi <= 0) return 100;
  if (aqi <= 50) return Math.round(100 - (aqi / 50) * 15);
  if (aqi <= 100) return Math.round(85 - ((aqi - 50) / 50) * 20);
  if (aqi <= 150) return Math.round(65 - ((aqi - 100) / 50) * 20);
  if (aqi <= 200) return Math.round(45 - ((aqi - 150) / 50) * 18);
  if (aqi <= 300) return Math.round(27 - ((aqi - 200) / 100) * 17);
  return Math.round(clamp(10 - ((aqi - 300) / 200) * 10, 0, 10));
}

/**
 * Score visibility / fog on a 0-100 sub-scale.
 * @param {number|null} visibilityKm
 * @param {string} fogRiskLevel
 * @returns {number}
 */
function scoreVisibilityComponent(visibilityKm, fogRiskLevel) {
  if (visibilityKm !== null && Number.isFinite(visibilityKm)) {
    if (visibilityKm >= 6) return 100;
    if (visibilityKm >= 3) return 80;
    if (visibilityKm >= 1) return 58;
    if (visibilityKm >= 0.4) return 32;
    return 12;
  }
  if (fogRiskLevel === 'Dense Fog') return 25;
  if (fogRiskLevel === 'Moderate Fog') return 48;
  if (fogRiskLevel === 'Mist / Haze') return 70;
  return 85;
}

/**
 * Score winter temperature comfort / cold-inversion stress (0-100).
 * @param {number|null} tempC
 * @returns {number}
 */
function scoreTemperatureComponent(tempC) {
  if (tempC === null || !Number.isFinite(tempC)) return 65;
  if (tempC >= 16 && tempC <= 26) return 95;
  if (tempC >= 10 && tempC < 16) return 75;
  if (tempC >= 5 && tempC < 10) return 52;
  if (tempC < 5) return 30;
  return 80;
}

/**
 * Score humidity particulate-hygroscopic trapping risk (0-100).
 * @param {number|null} humidityPct
 * @returns {number}
 */
function scoreHumidityComponent(humidityPct) {
  if (humidityPct === null || !Number.isFinite(humidityPct)) return 65;
  if (humidityPct >= 40 && humidityPct <= 60) return 95;
  if (humidityPct > 60 && humidityPct <= 75) return 72;
  if (humidityPct > 75 && humidityPct <= 85) return 48;
  if (humidityPct > 85) return 28;
  return 75;
}

/**
 * Compute an explainable Winter Safety Score (0 - 100).
 *
 * @param {object} params
 * @param {number} params.aqi
 * @param {number} params.pm25
 * @param {number|null} params.temp
 * @param {number|null} params.humidity
 * @param {number|null} [params.visibilityKm]
 * @param {boolean} [params.visibilityMeasured]
 * @param {string} [params.fogRiskLevel]
 * @param {boolean} [params.isLiveAqi]
 * @param {boolean} [params.isLiveWeather]
 * @param {import('../../types').Language} [params.lang]
 * @returns {import('../../types').WinterSafetyScore}
 */
export function computeWinterSafetyScore({
  aqi,
  pm25,
  temp,
  humidity,
  visibilityKm = null,
  visibilityMeasured = false,
  fogRiskLevel = 'Clear',
  isLiveAqi = false,
  isLiveWeather = false,
  lang = 'en'
}) {
  const aqiSub = scoreAqiComponent(Number(aqi) || 0);
  const visSub = scoreVisibilityComponent(visibilityKm, fogRiskLevel);
  const tempSub = scoreTemperatureComponent(temp);
  const humSub = scoreHumidityComponent(humidity);

  const weighted = Math.round(aqiSub * 0.55 + visSub * 0.2 + tempSub * 0.15 + humSub * 0.1);
  const score = clamp(weighted, 0, 100);

  let bandKey = 'Unsafe / High Risk';
  let tone = 'rose';
  if (score >= 75) {
    bandKey = 'Favorable';
    tone = 'emerald';
  } else if (score >= 55) {
    bandKey = 'Moderate Caution';
    tone = 'amber';
  } else if (score >= 35) {
    bandKey = 'Poor / Restricted';
    tone = 'orange';
  }

  /** @type {string[]} */
  const measuredInputs = [];
  /** @type {string[]} */
  const estimatedInputs = [];

  if (isLiveAqi) measuredInputs.push(`AQI (${aqi})`, `PM2.5 (${pm25} µg/m³)`);
  else estimatedInputs.push(`Baseline AQI (${aqi})`);

  if (isLiveWeather && temp !== null && humidity !== null) {
    measuredInputs.push(`Temp (${temp}°C)`, `Humidity (${humidity}%)`);
  } else {
    estimatedInputs.push('Baseline Temp & Humidity');
  }

  if (visibilityMeasured && visibilityKm !== null) {
    measuredInputs.push(`Visibility (${visibilityKm} km)`);
  } else {
    estimatedInputs.push('Fog/Visibility (estimated from dew point)');
  }

  const confidence =
    isLiveAqi && isLiveWeather && visibilityMeasured
      ? 'high'
      : isLiveAqi || isLiveWeather
        ? 'moderate'
        : 'limited';

  /** @type {import('../../types').SafetyScoreFactor[]} */
  const factors = [
    {
      id: 'aqi',
      label: translatePhrase('Air Quality (AQI / PM2.5)', lang),
      subScore: aqiSub,
      weightPercent: 55,
      provenance: isLiveAqi ? 'live' : 'reference',
      detail: `AQI ${aqi} (PM2.5 ${pm25} µg/m³)`
    },
    {
      id: 'visibility',
      label: translatePhrase('Fog & Visibility', lang),
      subScore: visSub,
      weightPercent: 20,
      provenance: visibilityMeasured ? 'live' : 'estimated',
      detail: visibilityMeasured && visibilityKm !== null ? `${visibilityKm} km` : fogRiskLevel
    },
    {
      id: 'temperature',
      label: translatePhrase('Cold & Inversion Stress', lang),
      subScore: tempSub,
      weightPercent: 15,
      provenance: isLiveWeather ? 'live' : 'reference',
      detail: temp !== null ? `${temp}°C` : 'N/A'
    },
    {
      id: 'humidity',
      label: translatePhrase('Humidity & Smog Trapping', lang),
      subScore: humSub,
      weightPercent: 10,
      provenance: isLiveWeather ? 'live' : 'reference',
      detail: humidity !== null ? `${humidity}%` : 'N/A'
    }
  ];

  const drivers = [];
  if (aqiSub < 45) {
    drivers.push(
      lang === 'hi'
        ? `उच्च PM2.5 (${pm25} µg/m³) ने स्कोर को काफी कम किया है`
        : `elevated PM2.5 (${pm25} µg/m³) heavily lowers the score`
    );
  } else if (aqiSub >= 75) {
    drivers.push(
      lang === 'hi'
        ? `अपेक्षित सीमा में AQI (${aqi}) स्कोर को सहारा देता है`
        : `manageable AQI (${aqi}) supports safer outdoor conditions`
    );
  }

  if (visSub < 50) {
    drivers.push(
      lang === 'hi'
        ? `कम दृश्यता / कोहरे का जोखिम (${fogRiskLevel}) बाहरी आवाजाही को कठिन बनाता है`
        : `reduced visibility / fog risk (${fogRiskLevel}) adds travel hazard`
    );
  }

  if (temp !== null && temp < 10) {
    drivers.push(
      lang === 'hi'
        ? `ठंडा तापमान (${temp}°C) सुबह के थर्मल इनवर्जन को बढ़ाता है`
        : `cold air (${temp}°C) strengthens surface thermal inversion`
    );
  }

  const explanationPrefix =
    lang === 'hi'
      ? `विंटर सेफ्टी स्कोर ${score}/100 (${translatePhrase(bandKey, lang)}) है`
      : `Winter Safety Score is ${score}/100 (${bandKey})`;

  const explanationBody =
    drivers.length > 0
      ? `: ${drivers.join('; ')}.`
      : lang === 'hi'
        ? ' — संयुक्त AQI, मौसम और दृश्यता संकेतों के आधार पर।'
        : ' based on combined AQI, weather, and visibility signals.';

  const estimationCaveat =
    estimatedInputs.length > 0
      ? lang === 'hi'
        ? ' नोट: बिना लाइव सेंसर वाले भाग अनुमानित या संदर्भ डेटा हैं।'
        : ' Note: items marked estimated or reference are not live sensor measurements.'
      : '';

  return {
    score,
    band: translatePhrase(bandKey, lang),
    bandKey,
    tone,
    confidence,
    measuredInputs,
    estimatedInputs,
    factors,
    explanation: `${explanationPrefix}${explanationBody}${estimationCaveat}`
  };
}
