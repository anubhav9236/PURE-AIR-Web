import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  analyzeFogAndVisibility,
  archiveWinterReport,
  buildOutdoorActivityPlan,
  buildSmartWinterRecommendations,
  classifyWeatherCode,
  compareNearbyStations,
  computeDewPointC,
  computeWinterSafetyScore,
  DEFAULT_ALERT_PREFS,
  dispatchWinterAlert,
  evaluateStationFreshness,
  evaluateWinterAlert,
  fetchAwsStatus,
  fetchWinterLiveBundle,
  haversineKm,
  loadAlertPrefs,
  saveAlertPrefs,
  syncAlertPreferences
} from '../../src/services/winterService.js';
import { ALL_INDIAN_CITIES } from '../../src/services/telemetryService.js';

const DELHI = ALL_INDIAN_CITIES[0];

describe('Fog & Visibility analyzer', () => {
  it('computes dew point accurately from temperature and humidity', () => {
    const dp = computeDewPointC(12, 92);
    expect(dp).toBeGreaterThan(10);
    expect(dp).toBeLessThan(12);
    expect(computeDewPointC(15, 0)).toBeNull();
  });

  it('distinguishes measured visibility from dew-point estimates across fog bands', () => {
    const dense = analyzeFogAndVisibility({
      temp: 10,
      humidity: 92,
      visibilityMeters: 350,
      weatherCode: 45
    });
    expect(dense.visibilityMeasured).toBe(true);
    expect(dense.visibilityKm).toBe(0.35);
    expect(dense.fogRiskSource).toBe('measured');
    expect(dense.fogRiskLevel).toBe('Dense Fog');

    const moderate = analyzeFogAndVisibility({
      temp: 14,
      humidity: 80,
      visibilityMeters: 800,
      weatherCode: 2
    });
    expect(moderate.fogRiskLevel).toBe('Moderate Fog');

    const mist = analyzeFogAndVisibility({
      temp: 16,
      humidity: 70,
      visibilityMeters: 2500,
      weatherCode: 1
    });
    expect(mist.fogRiskLevel).toBe('Mist / Haze');

    const clear = analyzeFogAndVisibility({
      temp: 22,
      humidity: 45,
      visibilityMeters: 8000,
      weatherCode: 0
    });
    expect(clear.fogRiskLevel).toBe('Clear');

    const estimatedDense = analyzeFogAndVisibility({
      temp: 10,
      humidity: 95,
      visibilityMeters: null,
      weatherCode: null
    });
    expect(estimatedDense.visibilityMeasured).toBe(false);
    expect(estimatedDense.fogRiskLevel).toBe('Dense Fog');

    const estimatedMod = analyzeFogAndVisibility({
      temp: 12,
      humidity: 84,
      visibilityMeters: null
    });
    expect(estimatedMod.fogRiskLevel).toBe('Moderate Fog');

    const estimatedMist = analyzeFogAndVisibility({
      temp: 15,
      humidity: 72,
      visibilityMeters: null
    });
    expect(estimatedMist.fogRiskLevel).toBe('Mist / Haze');

    expect(classifyWeatherCode(null, 'en')).toBe('Condition unavailable');
    expect(classifyWeatherCode(999, 'en')).toBe('Weather code 999');
  });
});

describe('Winter Safety Score', () => {
  it('explains high, moderate, poor, and unsafe scores in English and Hindi', () => {
    const unsafe = computeWinterSafetyScore({
      aqi: 340,
      pm25: 290,
      temp: 4,
      humidity: 90,
      visibilityKm: 0.3,
      visibilityMeasured: true,
      fogRiskLevel: 'Dense Fog',
      isLiveAqi: true,
      isLiveWeather: true,
      lang: 'en'
    });
    expect(unsafe.score).toBeLessThan(35);
    expect(unsafe.confidence).toBe('high');
    expect(unsafe.explanation).toMatch(/PM2\.5/i);

    const poor = computeWinterSafetyScore({
      aqi: 170,
      pm25: 90,
      temp: 8,
      humidity: 78,
      visibilityKm: 1.5,
      visibilityMeasured: true,
      fogRiskLevel: 'Mist / Haze',
      isLiveAqi: true,
      isLiveWeather: false,
      lang: 'hi'
    });
    expect(poor.score).toBeGreaterThanOrEqual(35);
    expect(poor.score).toBeLessThan(55);
    expect(poor.confidence).toBe('moderate');

    const moderate = computeWinterSafetyScore({
      aqi: 95,
      pm25: 33,
      temp: 14,
      humidity: 68,
      visibilityKm: 3.5,
      visibilityMeasured: true,
      fogRiskLevel: 'Mist / Haze',
      isLiveAqi: true,
      isLiveWeather: true
    });
    expect(moderate.score).toBeGreaterThanOrEqual(55);

    const good = computeWinterSafetyScore({
      aqi: 38,
      pm25: 9,
      temp: 21,
      humidity: 50,
      visibilityKm: 10,
      visibilityMeasured: false,
      fogRiskLevel: 'Clear',
      isLiveAqi: false,
      isLiveWeather: false
    });
    expect(good.score).toBeGreaterThanOrEqual(75);
    expect(good.confidence).toBe('limited');
  });
});

describe('Outdoor Activity Planner & Recommendations', () => {
  it('covers Recommended, Caution, and Avoid Outdoors states in EN and HI', () => {
    const clearFog = analyzeFogAndVisibility({
      temp: 20,
      humidity: 50,
      visibilityMeters: 8000,
      weatherCode: 0
    });
    const highScore = computeWinterSafetyScore({
      aqi: 42,
      pm25: 10,
      temp: 20,
      humidity: 50,
      visibilityKm: 8,
      visibilityMeasured: true,
      fogRiskLevel: 'Clear',
      isLiveAqi: true,
      isLiveWeather: true
    });
    const recommendedPlan = buildOutdoorActivityPlan({
      city: DELHI,
      liveTelemetry: {
        cityId: 'delhi',
        cityName: 'Delhi NCR',
        source: 'live',
        provider: 'Open-Meteo',
        aqi: 42,
        pm25: 10,
        pm10: 25,
        no2: 15,
        temp: 20,
        humidity: 50,
        visibilityMeters: 8000,
        weatherCode: 0,
        observedAt: new Date().toISOString(),
        fetchedAt: new Date().toISOString(),
        hourly: [
          {
            time: '12:00',
            hourLabel: '12:00',
            pm25: 10,
            pm10: 20,
            aqi: 42,
            temp: 20,
            humidity: 50,
            visibilityKm: 8
          },
          {
            time: '13:00',
            hourLabel: '13:00',
            pm25: 8,
            pm10: 18,
            aqi: 33,
            temp: 21,
            humidity: 48,
            visibilityKm: 8
          },
          {
            time: '14:00',
            hourLabel: '14:00',
            pm25: 9,
            pm10: 19,
            aqi: 38,
            temp: 21,
            humidity: 48,
            visibilityKm: 8
          }
        ],
        stations: []
      },
      fogReport: clearFog,
      safetyScore: highScore
    });
    expect(recommendedPlan.every((p) => p.suitability === 'Recommended')).toBe(true);

    const modFog = analyzeFogAndVisibility({
      temp: 7,
      humidity: 82,
      visibilityMeters: 900,
      weatherCode: 2
    });
    const modScore = computeWinterSafetyScore({
      aqi: 110,
      pm25: 39,
      temp: 7,
      humidity: 82,
      visibilityKm: 0.9,
      visibilityMeasured: true,
      fogRiskLevel: 'Moderate Fog'
    });
    const cautionPlan = buildOutdoorActivityPlan({
      city: { ...DELHI, aqi: 110, pm25: 39 },
      liveTelemetry: null,
      fogReport: modFog,
      safetyScore: modScore,
      lang: 'hi'
    });
    expect(cautionPlan.some((p) => p.suitability === 'Caution')).toBe(true);

    const recsFav = buildSmartWinterRecommendations({
      city: { ...DELHI, aqi: 42, pm25: 10 },
      fogReport: clearFog,
      safetyScore: highScore,
      focusGroup: 'children',
      lang: 'en'
    });
    expect(recsFav.outdoorFavorable).toBe(true);

    const recsCommuter = buildSmartWinterRecommendations({
      city: DELHI,
      fogReport: modFog,
      safetyScore: modScore,
      focusGroup: 'commuter',
      lang: 'hi'
    });
    expect(recsCommuter.outdoorFavorable).toBe(false);
    expect(recsCommuter.personalizedActions.length).toBeGreaterThan(0);

    const recsSeniors = buildSmartWinterRecommendations({
      city: DELHI,
      fogReport: modFog,
      safetyScore: modScore,
      focusGroup: 'seniors',
      lang: 'en'
    });
    expect(recsSeniors.personalizedActions[0]).toMatch(/10:00 AM/i);
  });
});

describe('Clear Air Window station comparison', () => {
  it('never marks an area safe based on stale or missing readings', () => {
    const nowMs = Date.parse('2026-12-18T12:00:00Z');
    expect(haversineKm(28.6139, 77.209, 28.5355, 77.391)).toBeGreaterThan(15);
    expect(evaluateStationFreshness(null, nowMs).freshness).toBe('missing');
    expect(evaluateStationFreshness('not-a-date', nowMs).freshness).toBe('missing');

    const empty = compareNearbyStations({ city: DELHI, nowMs, stations: [] });
    expect(empty.trustedCount).toBe(0);

    const result = compareNearbyStations({
      city: DELHI,
      nowMs,
      stations: [
        {
          id: 'stale-low',
          name: 'Stale Clean Station',
          lat: 28.62,
          lon: 77.22,
          pm25: 8,
          lastReportedAt: '2026-12-18T02:00:00Z'
        },
        {
          id: 'missing-reading',
          name: 'Offline Sensor',
          lat: 28.63,
          lon: 77.23,
          pm25: null,
          lastReportedAt: '2026-12-18T11:30:00Z'
        }
      ]
    });

    expect(result.trustedCount).toBe(0);
    expect(result.hasSafeArea).toBe(false);
    expect(result.summary).toMatch(/never marks an area safe from outdated/i);
  });

  it('identifies the cleanest fresh station when valid readings exist', () => {
    const nowMs = Date.parse('2026-12-18T12:00:00Z');
    const result = compareNearbyStations({
      city: DELHI,
      nowMs,
      stations: [
        {
          id: 's1',
          name: 'Station A',
          lat: 28.61,
          lon: 77.21,
          pm25: 120,
          lastReportedAt: '2026-12-18T11:45:00Z'
        },
        {
          id: 's2',
          name: 'Station B',
          lat: 28.7,
          lon: 77.3,
          pm25: 10,
          lastReportedAt: '2026-12-18T11:50:00Z'
        }
      ]
    });

    expect(result.trustedCount).toBe(2);
    expect(result.hasSafeArea).toBe(true);
    expect(result.cleanestTrustedStation?.id).toBe('s2');
  });
});

describe('Smart Notifications & Winter API client', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('handles disabled, safe, triggered, and duplicate-suppressed alerts', () => {
    saveAlertPrefs({ ...DEFAULT_ALERT_PREFS, aqiThreshold: 150, cooldownMinutes: 90 });
    const loaded = loadAlertPrefs();
    expect(loaded.aqiThreshold).toBe(150);

    const paused = evaluateWinterAlert({
      prefs: { ...loaded, enabled: false },
      aqi: 300,
      visibilityKm: 0.2,
      fogRiskLevel: 'Dense Fog',
      cityId: 'delhi',
      cityName: 'Delhi NCR'
    });
    expect(paused.shouldNotify).toBe(false);

    const safe = evaluateWinterAlert({
      prefs: loaded,
      aqi: 80,
      visibilityKm: 5,
      fogRiskLevel: 'Clear',
      cityId: 'delhi',
      cityName: 'Delhi NCR'
    });
    expect(safe.shouldNotify).toBe(false);

    const nowMs = Date.parse('2026-12-18T12:00:00Z');
    const first = evaluateWinterAlert({
      prefs: loaded,
      aqi: 260,
      visibilityKm: 0.4,
      fogRiskLevel: 'Dense Fog',
      cityId: 'delhi',
      cityName: 'Delhi NCR',
      nowMs
    });
    expect(first.shouldNotify).toBe(true);

    const duplicate = evaluateWinterAlert({
      prefs: {
        ...loaded,
        lastNotifiedAt: new Date(nowMs - 10 * 60_000).toISOString(),
        lastAlertSignature: first.signature
      },
      aqi: 262,
      visibilityKm: 0.4,
      fogRiskLevel: 'Dense Fog',
      cityId: 'delhi',
      cityName: 'Delhi NCR',
      nowMs
    });
    expect(duplicate.shouldNotify).toBe(false);
    expect(duplicate.suppressedDuplicate).toBe(true);
  });

  it('handles network failures cleanly across all client calls', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    const bundle = await fetchWinterLiveBundle(DELHI);
    expect(bundle.source).toBe('unavailable');

    const aws = await fetchAwsStatus();
    expect(aws.awsConfigured).toBe(false);

    const pref = await syncAlertPreferences('fam', DEFAULT_ALERT_PREFS);
    expect(pref.ok).toBe(false);

    const alert = await dispatchWinterAlert({ cityId: 'delhi' });
    expect(alert.dispatched).toBe(false);

    const report = await archiveWinterReport({ cityId: 'delhi' });
    expect(report.storedInS3).toBe(false);
  });
});
