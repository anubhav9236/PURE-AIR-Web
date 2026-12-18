/**
 * Shared type definitions for PureAir Life.
 *
 * The app is written in JavaScript with JSDoc annotations, and the whole source
 * tree is checked by `tsc --noEmit` (see `npm run typecheck`). Keeping the
 * domain shapes in one place means a change to, say, the city catalogue is
 * caught everywhere it is used instead of drifting.
 *
 * Import them from JavaScript with:
 *
 *   @param {import('../types').CityRecord} props.hotspot
 */

/** The interface languages the app ships. */
export type Language = 'en' | 'hi';

/**
 * One city in the shipped reference catalogue.
 *
 * These are *modelled* winter-episode reference values, not a live
 * monitoring feed.
 */
export interface CityRecord {
  /** stable slug used by the city picker */
  id: string;
  /** display name */
  name: string;
  /** state or union territory */
  state: string;
  /** broad geographic band */
  region: string;
  /** latitude in decimal degrees */
  lat: number;
  /** longitude in decimal degrees */
  lon: number;
  /** AQI derived from {@link CityRecord.pm25}; null when no direct baseline exists */
  aqi: number | null;
  /** fine particulate concentration in µg/m³ */
  pm25: number | null;
  /** coarse particulate concentration in µg/m³ */
  pm10: number | null;
  /** nitrogen dioxide in ppb */
  no2: number | null;
  /** air temperature in °C */
  temp: number;
  /** relative humidity in percent */
  humidity: number;
  /** description of the inversion physics */
  inversionStrength: string;
  /** description of the smog chemistry */
  smogType: string;
  /** AQI category label */
  status: string;
  /** hex colour used for the status marker */
  color: string;
  /** hours of peak inversion danger */
  peakSmogHours: string;
  /** the safest outdoor window */
  safeWindow: string;
  /** optional district name for dynamic All-India locations */
  district?: string;
  /** optional locality/town/village name */
  locality?: string;
  /** Hindi name when available */
  nameHi?: string;
  /** true when resolved dynamically outside the 37-city catalogue */
  isDynamicLocation?: boolean;
  /** geocoding provider name */
  locationSource?: string;
  /** nearest catalogue baseline city name */
  nearestReferenceCity?: string;
  /** distance to nearest catalogue city in km */
  nearestReferenceDistanceKm?: number;
  /** nearest catalogue city's reference PM2.5 (for indoor simulator only, never shown as town AQI) */
  nearestReferencePm25?: number;
}

/** A point on the modelled 24-hour pollution curve. */
export interface DiurnalPoint {
  /** hour label, e.g. `07:00` */
  hour: string;
  /** the hour of day */
  hourNum: number;
  /** modelled PM2.5 concentration in µg/m³ */
  pm25: number;
  /** modelled AQI at that hour */
  aqi: number;
  /** the AQI band label */
  category: string;
  /** hex colour for the band */
  color: string;
  /** whether the hour is in the safe window */
  isSafeWindow: boolean;
  /** whether the hour is an inversion peak */
  isSeverePeak: boolean;
  /** what to do in that hour */
  action: string;
}

/** The AQI band the current city sits in. */
export interface AqiBand {
  /** band label, e.g. `Hazardous` */
  label: string;
  /** hex colour for the band */
  color: string;
  /** Tailwind classes for the band chip */
  badge: string;
  /** short guidance shown in the hazard board */
  advice: string;
}

/** One step of a generated smog-armour routine. */
export interface RoutineBlock {
  /** the window this step covers */
  time: string;
  /** the inversion phase it falls in */
  phase: string;
  /** qualitative risk label */
  hazardLevel: string;
  /** what the household should do */
  action: string;
  /** an indoor air-quality fix for the step */
  iaqHack: string;
  /** the low-emission alternative */
  sustainableSwap: string;
  /** the quantified effect of the step */
  directImpact: string;
}

/** A generated smog-armour routine. */
export interface Routine {
  /** headline for the routine */
  summaryTitle: string;
  /** what makes today dangerous */
  threatAnalysis: string;
  /** the ordered steps */
  timeBlocks: RoutineBlock[];
  /** the quantified family impact */
  directImpactStatement: string;
  /** required action during a hazard */
  emergencyActionAlert: string;
  /** where the routine came from */
  source: 'live' | 'fallback';
}

/** One ranked fix inside a {@link VisionAudit}. */
export interface VisionFix {
  /** the order of the fix */
  step: number;
  /** short name of the fix */
  title: string;
  /** how to carry it out */
  diyFix: string;
  /** estimated cost in US dollars */
  estimatedCostUsd: number;
  /** expected PM reduction in percent */
  pmReductionPercent: number;
}

/** A room vision audit report. */
export interface VisionAudit {
  /** what the model saw in the photo */
  roomDetected: string;
  /** 0-100 leakage risk */
  leakageRiskScore: number;
  /** the flaws found */
  primaryVulnerabilities: string[];
  /** the ranked fixes */
  stepByStepFixes: VisionFix[];
  /** where to put a purifier */
  airPurifierPlacementAdvice: string;
  /** the expected indoor effect */
  cleanAirDeliveryImpact: string;
  /** where the report came from */
  source: 'live' | 'fallback';
}

/** A message in the Clean Air AI conversation. */
export interface ChatMessage {
  /** stable identifier */
  id: number | string;
  /** who produced the message */
  sender: 'user' | 'bot';
  /** the message body */
  text: string;
  /** `live` or `fallback` for assistant replies */
  source?: 'live' | 'fallback';
  /** the model that answered, when known */
  model?: string;
  /** human-readable time */
  timestamp: string;
}

/** The result of probing the AI provider. */
export interface ProviderStatus {
  /** whether a provider is reachable */
  configured: boolean;
  /** how a call would be made */
  transport: 'proxy' | 'direct' | 'none';
  /** the models the provider offers */
  models: string[];
}

/** The household profile that drives routine generation. */
export interface FamilyProfile {
  /** number of adults in the household */
  adults: number;
  /** number of children */
  children: number;
  /** number of elderly members */
  elderly: number;
  /** primary commute mode */
  commute: string;
  /** home heating source */
  heating: string;
  /** primary cooking style */
  cooking: string;
  /** the vulnerable groups present */
  vulnerabilities: string[];
}

/**
 * The four kinds of information the interface can show.
 *
 * - `reference` - a shipped, modelled baseline for the city.
 * - `estimated` - computed by a documented physical or statistical model.
 * - `advisory` - general guidance not tied to a measurement.
 * - `live` - a genuine model response from the provider.
 */
export type ProvenanceKind = 'reference' | 'estimated' | 'advisory' | 'live';

/** Hourly point returned from live air/weather telemetry or reference curve. */
export interface WinterHourlyPoint {
  time: string;
  hourLabel: string;
  pm25: number | null;
  pm10: number | null;
  aqi: number | null;
  temp: number | null;
  humidity: number | null;
  visibilityKm: number | null;
}

/** Data reliability classification for AQI readings. */
export type ReliabilityStatus =
  | 'VERIFIED STATION DATA'
  | 'THIRD-PARTY STATION DATA'
  | 'SATELLITE/MODEL ESTIMATE'
  | 'NEARBY STATION DATA'
  | 'STALE DATA'
  | 'DATA UNAVAILABLE';

/** Independent reading from one data provider for transparent comparison. */
export interface ProviderReading {
  provider: string;
  networkTier: 'official-cpcb' | 'openaq-station' | 'satellite-model';
  reliability: ReliabilityStatus;
  aqi: number | null;
  aqiStandard: 'Indian CPCB NAQI' | 'US EPA AQI';
  mainPollutant: string | null;
  pm25: number | null;
  pm10: number | null;
  stationName: string;
  distanceKm: number | null;
  observedAt: string | null;
  isEstimate: boolean;
  methodologyNote: string;
}

/** Live monitoring response for a city. */
export interface LiveTelemetrySnapshot {
  cityId: string;
  cityName: string;
  source: 'live' | 'unavailable';
  provider: string;
  reliability: ReliabilityStatus;
  aqiStandard: 'Indian CPCB NAQI' | 'US EPA AQI';
  mainPollutant: string | null;
  aqi: number | null;
  usAqi?: number | null;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  o3?: number | null;
  so2?: number | null;
  co?: number | null;
  temp: number | null;
  humidity: number | null;
  visibilityMeters: number | null;
  weatherCode: number | null;
  observedAt: string | null;
  fetchedAt: string;
  directStationAvailable: boolean;
  nearestStationName?: string | null;
  nearestStationDistanceKm?: number | null;
  stationCoverageNote?: string;
  providerReadings?: ProviderReading[];
  hourly: WinterHourlyPoint[];
  stations: Array<Record<string, any>>;
  error?: string;
}

/** Fog & visibility report separating measured vs estimated signals. */
export interface FogVisibilityReport {
  visibilityKm: number | null;
  visibilityMeasured: boolean;
  temp: number | null;
  humidity: number | null;
  dewPointC: number | null;
  dewSpreadC: number | null;
  weatherCode: number | null;
  weatherCondition: string;
  fogRisk: string;
  fogRiskLevel: string;
  fogRiskSource: 'measured' | 'estimated';
  summary: string;
}

/** Factor contribution inside a WinterSafetyScore. */
export interface SafetyScoreFactor {
  id: string;
  label: string;
  subScore: number;
  weightPercent: number;
  provenance: 'live' | 'estimated' | 'reference';
  detail: string;
}

/** Composite Winter Safety Score with provenance disclosure. */
export interface WinterSafetyScore {
  score: number;
  band: string;
  bandKey: string;
  tone: string;
  confidence: 'high' | 'moderate' | 'limited';
  measuredInputs: string[];
  estimatedInputs: string[];
  factors: SafetyScoreFactor[];
  explanation: string;
}

/** Outdoor activity recommendation item. */
export interface ActivityRecommendation {
  id: 'walking' | 'jogging' | 'cycling' | 'sports';
  label: string;
  suitability: 'Recommended' | 'Caution' | 'Avoid Outdoors';
  suitabilityTone: 'emerald' | 'amber' | 'rose';
  bestWindow: string;
  windowSource: 'live' | 'reference';
  risks: string[];
  precautions: string[];
  disclaimer: string;
}

/** Normalized nearby monitoring station entry. */
export interface MonitoringStation {
  id: string;
  name: string;
  lat?: number | null;
  lon?: number | null;
  distanceKm: number | null;
  aqi: number | null;
  pm25: number | null;
  pm10: number | null;
  lastReportedAt: string | null;
  ageMinutes: number | null;
  status: 'fresh' | 'stale' | 'missing' | 'unreliable';
  safeToTrust: boolean;
  categoryLabel: string;
  provider: string;
}

/** Result of comparing nearby stations for a Clear Air Window. */
export interface StationComparisonResult {
  stations: MonitoringStation[];
  trustedCount: number;
  staleOrInvalidCount: number;
  cleanestTrustedStation: MonitoringStation | null;
  hasSafeArea: boolean;
  summary: string;
}

/** Personalized winter recommendation bundle. */
export interface WinterRecommendationReport {
  headline: string;
  outdoorFavorable: boolean;
  indoorAlternatives: string[];
  protectionTips: string[];
  personalizedActions: string[];
  source: 'live-informed' | 'reference-informed';
}

/** User-configurable winter alert preferences. */
export interface AlertPreferences {
  enabled: boolean;
  aqiThreshold: number;
  fogVisibilityThresholdKm: number;
  cooldownMinutes: number;
  browserNotifications: boolean;
  emailOptIn: string;
  awsSyncEnabled: boolean;
  lastNotifiedAt: string | null;
  lastAlertSignature: string | null;
}

/** Evaluation outcome of alert thresholds and deduplication. */
export interface AlertEvaluation {
  shouldNotify: boolean;
  suppressedDuplicate: boolean;
  severity: 'none' | 'warning' | 'critical';
  reasons: string[];
  signature: string | null;
  message: string;
}
