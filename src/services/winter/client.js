/**
 * Same-origin HTTP client for Winter live telemetry & optional AWS sync.
 *
 * All calls target `/api/winter*` so CSP (`connect-src 'self'`) stays strict
 * and AWS credentials/API secrets never reach the browser.
 */

/**
 * Fetch live AQI, weather, visibility, hourly forecast, and nearby stations
 * for a selected city. Degrades gracefully to `source: 'unavailable'` on
 * network or server errors.
 *
 * @param {import('../../types').CityRecord} city
 * @returns {Promise<import('../../types').LiveTelemetrySnapshot>}
 */
export async function fetchWinterLiveBundle(city) {
  const nowIso = new Date().toISOString();
  const unavailable = (error) => ({
    cityId: city.id,
    cityName: city.name,
    source: /** @type {const} */ ('unavailable'),
    provider: 'Unavailable',
    reliability: /** @type {const} */ ('DATA UNAVAILABLE'),
    aqiStandard: /** @type {const} */ ('Indian CPCB NAQI'),
    mainPollutant: null,
    directStationAvailable: false,
    providerReadings: [],
    aqi: null,
    pm25: null,
    pm10: null,
    no2: null,
    temp: null,
    humidity: null,
    visibilityMeters: null,
    weatherCode: null,
    observedAt: null,
    fetchedAt: nowIso,
    hourly: [],
    stations: [],
    error
  });

  try {
    const query = new URLSearchParams({
      cityId: city.id,
      name: city.name,
      lat: String(city.lat),
      lon: String(city.lon)
    });
    const response = await fetch(`/api/winter?${query.toString()}`, { method: 'GET' });
    if (!response.ok) {
      return unavailable(`Live endpoint returned HTTP ${response.status}.`);
    }
    const data = await response.json();
    if (!data || data.source !== 'live') {
      return unavailable(data?.error || 'Live monitoring feed is currently unavailable.');
    }
    return data;
  } catch {
    return unavailable('Live monitoring endpoint could not be reached.');
  }
}

/**
 * Probe AWS integration capability from the server without exposing secrets.
 * @returns {Promise<{ awsConfigured: boolean, mode: string, services: { lambda: boolean, apiGateway: boolean, dynamodb: boolean, sns: boolean, s3: boolean } }>}
 */
export async function fetchAwsStatus() {
  try {
    const response = await fetch('/api/winter/aws-status', { method: 'GET' });
    if (!response.ok) {
      return {
        awsConfigured: false,
        mode: 'local-only',
        services: { lambda: false, apiGateway: false, dynamodb: false, sns: false, s3: false }
      };
    }
    const data = await response.json();
    return {
      awsConfigured: Boolean(data?.awsConfigured),
      mode: String(data?.mode || 'local-only'),
      services: data?.services || {
        lambda: false,
        apiGateway: false,
        dynamodb: false,
        sns: false,
        s3: false
      }
    };
  } catch {
    return {
      awsConfigured: false,
      mode: 'local-only',
      services: { lambda: false, apiGateway: false, dynamodb: false, sns: false, s3: false }
    };
  }
}

/**
 * Sync alert preferences to AWS DynamoDB (via backend/API Gateway) when configured.
 *
 * @param {string} subscriberId
 * @param {import('../../types').AlertPreferences} prefs
 * @returns {Promise<{ ok: boolean, mode: string, message: string }>}
 */
export async function syncAlertPreferences(subscriberId, prefs) {
  try {
    const response = await fetch('/api/winter/preferences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscriberId, preferences: prefs })
    });
    const data = await response.json();
    return {
      ok: Boolean(response.ok && data?.ok),
      mode: String(data?.mode || 'local'),
      message: String(data?.message || 'Preferences processed.')
    };
  } catch {
    return { ok: false, mode: 'local', message: 'Backend unreachable; kept in browser storage.' };
  }
}

/**
 * Dispatch an opt-in winter safety alert via backend/SNS when configured.
 *
 * @param {object} payload
 * @returns {Promise<{ ok: boolean, dispatched: boolean, mode: string, message: string }>}
 */
export async function dispatchWinterAlert(payload) {
  try {
    const response = await fetch('/api/winter/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    return {
      ok: Boolean(response.ok && data?.ok),
      dispatched: Boolean(data?.dispatched),
      mode: String(data?.mode || 'local'),
      message: String(data?.message || 'Alert evaluated.')
    };
  } catch {
    return { ok: false, dispatched: false, mode: 'local', message: 'Alert backend unreachable.' };
  }
}

/**
 * Save a Winter Safety snapshot report to Amazon S3 (or receive downloadable summary).
 *
 * @param {object} reportPayload
 * @returns {Promise<{ ok: boolean, storedInS3: boolean, key?: string, message: string }>}
 */
export async function archiveWinterReport(reportPayload) {
  try {
    const response = await fetch('/api/winter/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reportPayload)
    });
    const data = await response.json();
    return {
      ok: Boolean(response.ok && data?.ok),
      storedInS3: Boolean(data?.storedInS3),
      key: data?.key,
      message: String(data?.message || 'Report processed.')
    };
  } catch {
    return { ok: false, storedInS3: false, message: 'Report archive backend unreachable.' };
  }
}
