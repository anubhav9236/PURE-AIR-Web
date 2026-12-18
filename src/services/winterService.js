/**
 * Winter Hacks 2026 facade for PureAir Life.
 *
 * Exposes live telemetry, fog/visibility analysis, Winter Safety Score,
 * outdoor activity planning, Clear Air Window station comparison,
 * smart winter recommendations, and alert preferences/deduplication.
 */

export {
  analyzeFogAndVisibility,
  classifyWeatherCode,
  computeDewPointC
} from './winter/fogVisibility.js';
export { computeWinterSafetyScore } from './winter/safetyScore.js';
export { buildOutdoorActivityPlan } from './winter/activityPlanner.js';
export {
  compareNearbyStations,
  evaluateStationFreshness,
  haversineKm
} from './winter/stationComparison.js';
export { buildSmartWinterRecommendations } from './winter/recommendations.js';
export {
  DEFAULT_ALERT_PREFS,
  evaluateWinterAlert,
  loadAlertPrefs,
  saveAlertPrefs
} from './winter/notifications.js';
export {
  archiveWinterReport,
  dispatchWinterAlert,
  fetchAwsStatus,
  fetchWinterLiveBundle,
  syncAlertPreferences
} from './winter/client.js';
export { reverseGeocodeIndia, searchAllIndiaLocations } from './winter/locationClient.js';
