/**
 * Smart Notifications: preference persistence, threshold evaluation, and
 * duplicate-suppression logic.
 */

const PREFS_STORAGE_KEY = 'pureair_winter_alert_prefs_v1';

/** @type {import('../../types').AlertPreferences} */
export const DEFAULT_ALERT_PREFS = {
  enabled: true,
  aqiThreshold: 200,
  fogVisibilityThresholdKm: 1.0,
  cooldownMinutes: 120,
  browserNotifications: false,
  emailOptIn: '',
  awsSyncEnabled: false,
  lastNotifiedAt: null,
  lastAlertSignature: null
};

/**
 * Load persisted alert preferences safely.
 * @returns {import('../../types').AlertPreferences}
 */
export function loadAlertPrefs() {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ALERT_PREFS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_ALERT_PREFS,
      ...parsed,
      aqiThreshold: Math.max(50, Math.min(500, Number(parsed?.aqiThreshold) || 200)),
      fogVisibilityThresholdKm: Math.max(
        0.1,
        Math.min(10, Number(parsed?.fogVisibilityThresholdKm) || 1.0)
      ),
      cooldownMinutes: Math.max(15, Math.min(1440, Number(parsed?.cooldownMinutes) || 120))
    };
  } catch {
    return { ...DEFAULT_ALERT_PREFS };
  }
}

/**
 * Save alert preferences safely to localStorage.
 * @param {import('../../types').AlertPreferences} prefs
 */
export function saveAlertPrefs(prefs) {
  try {
    globalThis.localStorage?.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage quota or private browsing mode: ignore safely.
  }
}

/**
 * Evaluate whether an alert should fire, with duplicate suppression inside
 * the configured cooldown window.
 *
 * @param {object} params
 * @param {import('../../types').AlertPreferences} params.prefs
 * @param {number|null} params.aqi
 * @param {number|null} params.visibilityKm
 * @param {string} params.fogRiskLevel
 * @param {string} params.cityId
 * @param {string} params.cityName
 * @param {number} [params.nowMs]
 * @param {import('../../types').Language} [params.lang]
 * @returns {import('../../types').AlertEvaluation}
 */
export function evaluateWinterAlert({
  prefs,
  aqi,
  visibilityKm,
  fogRiskLevel,
  cityId,
  cityName,
  nowMs = Date.now(),
  lang = 'en'
}) {
  if (!prefs?.enabled) {
    return {
      shouldNotify: false,
      suppressedDuplicate: false,
      severity: 'none',
      reasons: [],
      signature: null,
      message: lang === 'hi' ? 'अलर्ट अभी बंद हैं।' : 'Alerts are currently paused.'
    };
  }

  const reasons = [];
  const reasonCodes = [];
  const numericAqi = aqi !== null && aqi !== undefined ? Number(aqi) : null;
  const numericVis =
    visibilityKm !== null && visibilityKm !== undefined ? Number(visibilityKm) : null;

  if (numericAqi !== null && Number.isFinite(numericAqi) && numericAqi >= prefs.aqiThreshold) {
    reasonCodes.push(`aqi:${Math.floor(numericAqi / 25) * 25}`);
    reasons.push(
      lang === 'hi'
        ? `AQI ${numericAqi} आपकी सीमा (${prefs.aqiThreshold}) से अधिक है`
        : `AQI ${numericAqi} exceeds your threshold (${prefs.aqiThreshold})`
    );
  }

  if (
    (numericVis !== null &&
      Number.isFinite(numericVis) &&
      numericVis <= prefs.fogVisibilityThresholdKm) ||
    fogRiskLevel === 'Dense Fog'
  ) {
    reasonCodes.push(`fog:${fogRiskLevel}`);
    reasons.push(
      numericVis !== null
        ? lang === 'hi'
          ? `दृश्यता घटकर ${numericVis} किमी हो गई है (${fogRiskLevel})`
          : `Visibility dropped to ${numericVis} km (${fogRiskLevel})`
        : lang === 'hi'
          ? `घने कोहरे का जोखिम (${fogRiskLevel})`
          : `Dense fog hazard detected (${fogRiskLevel})`
    );
  }

  if (reasons.length === 0) {
    return {
      shouldNotify: false,
      suppressedDuplicate: false,
      severity: 'none',
      reasons: [],
      signature: null,
      message:
        lang === 'hi'
          ? `${cityName} आपकी चुनी हुई अलर्ट सीमा के भीतर है।`
          : `${cityName} is within your configured alert thresholds.`
    };
  }

  const signature = `${cityId}|${reasonCodes.join('|')}`;
  const lastMs = prefs.lastNotifiedAt ? Date.parse(prefs.lastNotifiedAt) : NaN;
  const cooldownMs = (prefs.cooldownMinutes || 120) * 60_000;
  const withinCooldown =
    prefs.lastAlertSignature === signature &&
    Number.isFinite(lastMs) &&
    nowMs - lastMs < cooldownMs;

  const severity =
    (numericAqi !== null && numericAqi >= 300) || fogRiskLevel === 'Dense Fog'
      ? 'critical'
      : 'warning';

  if (withinCooldown) {
    return {
      shouldNotify: false,
      suppressedDuplicate: true,
      severity,
      reasons,
      signature,
      message:
        lang === 'hi'
          ? `डुप्लिकेट अलर्ट रोका गया (${prefs.cooldownMinutes} मिनट कूलडाउन सक्रिय): ${reasons.join('; ')}`
          : `Duplicate alert suppressed (${prefs.cooldownMinutes} min cooldown active): ${reasons.join('; ')}`
    };
  }

  return {
    shouldNotify: true,
    suppressedDuplicate: false,
    severity,
    reasons,
    signature,
    message: `${cityName}: ${reasons.join(' • ')}`
  };
}
