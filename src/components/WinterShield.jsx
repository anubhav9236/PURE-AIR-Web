import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Cloud,
  CloudFog,
  Compass,
  Download,
  Eye,
  HeartPulse,
  MapPin,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Thermometer
} from 'lucide-react';
import { calculateCpcbAqi, getCpcbAqiCategory } from '../services/telemetryService';
import {
  analyzeFogAndVisibility,
  archiveWinterReport,
  buildOutdoorActivityPlan,
  buildSmartWinterRecommendations,
  compareNearbyStations,
  computeWinterSafetyScore,
  dispatchWinterAlert,
  evaluateWinterAlert,
  fetchAwsStatus,
  fetchWinterLiveBundle,
  loadAlertPrefs,
  saveAlertPrefs,
  syncAlertPreferences
} from '../services/winterService';
import Provenance from './Provenance';
import IndiaLocationExplorer from './IndiaLocationExplorer';
import IndiaStationMap from './IndiaStationMap';
import { buildDynamicCityRecord } from '../services/indiaLocations.js';
import { useLanguage } from '../i18n/languageContext.js';

/**
 * Format an ISO timestamp in a concise local readable form.
 * @param {string|null|undefined} iso
 * @returns {string}
 */
function formatTimestamp(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/**
 * @param {object} props
 * @param {import('../types').CityRecord} props.hotspot
 * @param {(city: import('../types').CityRecord) => void} [props.onSelectHotspot]
 */
export default function WinterShield({ hotspot, onSelectHotspot }) {
  const { t, lang } = useLanguage();

  const [liveBundle, setLiveBundle] = useState(
    /** @type {import('../types').LiveTelemetrySnapshot|null} */ (null)
  );
  const [loadedCityId, setLoadedCityId] = useState(/** @type {string|null} */ (null));
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [focusGroup, setFocusGroup] = useState('family');
  const [prefs, setPrefs] = useState(() => loadAlertPrefs());
  const [awsStatus, setAwsStatus] = useState({
    awsConfigured: false,
    mode: 'local-only',
    services: { lambda: false, apiGateway: false, dynamodb: false, sns: false, s3: false }
  });
  const [actionMessage, setActionMessage] = useState('');
  const [alertFeedback, setAlertFeedback] = useState('');

  const focusSelectId = useId();
  const aqiThreshId = useId();
  const fogThreshId = useId();
  const cooldownId = useId();
  const emailId = useId();

  const loadingLive = manualRefreshing || loadedCityId !== hotspot.id;

  const loadLiveTelemetry = useCallback(async (city) => {
    setManualRefreshing(true);
    const result = await fetchWinterLiveBundle(city);
    setLiveBundle(result);
    setLoadedCityId(city.id);
    setManualRefreshing(false);
  }, []);

  useEffect(() => {
    let active = true;
    fetchWinterLiveBundle(hotspot)
      .then((result) => {
        if (active) {
          setLiveBundle(result);
          setLoadedCityId(hotspot.id);
        }
        return result;
      })
      .catch(() => {
        if (active) setLoadedCityId(hotspot.id);
        return null;
      });
    return () => {
      active = false;
    };
  }, [hotspot]);

  useEffect(() => {
    let active = true;
    fetchAwsStatus()
      .then((status) => {
        if (active) setAwsStatus(status);
        return status;
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  const isLive = liveBundle?.source === 'live';
  const hasCatalogueBaseline = !hotspot.isDynamicLocation && hotspot.pm25 !== null;
  const fallbackCpcb = useMemo(
    () =>
      hasCatalogueBaseline
        ? calculateCpcbAqi({ pm25: hotspot.pm25, pm10: hotspot.pm10, no2: hotspot.no2 })
        : null,
    [hasCatalogueBaseline, hotspot.pm25, hotspot.pm10, hotspot.no2]
  );
  const activeAqi = isLive ? (liveBundle?.aqi ?? null) : (fallbackCpcb?.aqi ?? null);
  const activeMainPollutant = isLive ? liveBundle?.mainPollutant : fallbackCpcb?.mainPollutant;
  const activePm25 = isLive
    ? (liveBundle?.pm25 ?? null)
    : hasCatalogueBaseline
      ? hotspot.pm25
      : null;
  const activePm10 = isLive
    ? (liveBundle?.pm10 ?? null)
    : hasCatalogueBaseline
      ? hotspot.pm10
      : null;
  const activeTemp = isLive && liveBundle?.temp !== null ? liveBundle.temp : hotspot.temp;
  const activeHumidity =
    isLive && liveBundle?.humidity !== null ? liveBundle.humidity : hotspot.humidity;
  const aqiBand = getCpcbAqiCategory(activeAqi, lang);
  const reliabilityStatus = isLive
    ? liveBundle?.reliability || 'SATELLITE/MODEL ESTIMATE'
    : 'DATA UNAVAILABLE';
  const reliabilityTone =
    reliabilityStatus === 'VERIFIED STATION DATA'
      ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
      : reliabilityStatus === 'THIRD-PARTY STATION DATA' ||
          reliabilityStatus === 'NEARBY STATION DATA'
        ? 'bg-sky-50 text-sky-900 border-sky-300'
        : reliabilityStatus === 'SATELLITE/MODEL ESTIMATE'
          ? 'bg-amber-50 text-amber-900 border-amber-300'
          : 'bg-rose-50 text-rose-900 border-rose-300';

  const fogReport = useMemo(
    () =>
      analyzeFogAndVisibility({
        temp: activeTemp,
        humidity: activeHumidity,
        visibilityMeters: isLive ? liveBundle?.visibilityMeters : null,
        weatherCode: isLive ? liveBundle?.weatherCode : null,
        lang
      }),
    [
      activeTemp,
      activeHumidity,
      isLive,
      liveBundle?.visibilityMeters,
      liveBundle?.weatherCode,
      lang
    ]
  );

  const safetyScore = useMemo(
    () =>
      computeWinterSafetyScore({
        aqi: activeAqi ?? hotspot.aqi ?? 0,
        pm25: activePm25 ?? hotspot.pm25 ?? 0,
        temp: activeTemp,
        humidity: activeHumidity,
        visibilityKm: fogReport.visibilityKm,
        visibilityMeasured: fogReport.visibilityMeasured,
        fogRiskLevel: fogReport.fogRiskLevel,
        isLiveAqi: Boolean(isLive && liveBundle?.aqi !== null),
        isLiveWeather: Boolean(isLive && liveBundle?.temp !== null),
        lang
      }),
    [
      activeAqi,
      activePm25,
      hotspot.aqi,
      hotspot.pm25,
      activeTemp,
      activeHumidity,
      fogReport,
      isLive,
      liveBundle,
      lang
    ]
  );

  const activityPlan = useMemo(
    () =>
      buildOutdoorActivityPlan({
        city: {
          ...hotspot,
          aqi: activeAqi ?? hotspot.aqi ?? 0,
          pm25: activePm25 ?? hotspot.pm25 ?? 0
        },
        liveTelemetry: liveBundle,
        fogReport,
        safetyScore,
        lang
      }),
    [hotspot, activeAqi, activePm25, liveBundle, fogReport, safetyScore, lang]
  );

  const stationComparison = useMemo(
    () =>
      compareNearbyStations({
        city: hotspot,
        stations: liveBundle?.stations || [],
        lang
      }),
    [hotspot, liveBundle?.stations, lang]
  );

  const recommendations = useMemo(
    () =>
      buildSmartWinterRecommendations({
        city: {
          ...hotspot,
          aqi: activeAqi ?? hotspot.aqi ?? 0,
          pm25: activePm25 ?? hotspot.pm25 ?? 0
        },
        liveTelemetry: liveBundle,
        fogReport,
        safetyScore,
        focusGroup,
        lang
      }),
    [hotspot, activeAqi, activePm25, liveBundle, fogReport, safetyScore, focusGroup, lang]
  );

  const alertEvaluation = useMemo(
    () =>
      evaluateWinterAlert({
        prefs,
        aqi: activeAqi,
        visibilityKm: fogReport.visibilityKm,
        fogRiskLevel: fogReport.fogRiskLevel,
        cityId: hotspot.id,
        cityName: hotspot.name,
        lang
      }),
    [
      prefs,
      activeAqi,
      fogReport.visibilityKm,
      fogReport.fogRiskLevel,
      hotspot.id,
      hotspot.name,
      lang
    ]
  );

  const updatePrefs = (patch) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveAlertPrefs(next);
      return next;
    });
  };

  const handleSavePrefs = async () => {
    saveAlertPrefs(prefs);
    const subscriberId = prefs.emailOptIn.trim() || `family-${hotspot.id}`;
    const res = await syncAlertPreferences(subscriberId, prefs);
    setAlertFeedback('');
    setActionMessage(res.message);
  };

  const handleEnableBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setAlertFeedback(
        lang === 'hi'
          ? 'यह ब्राउज़र डेस्कटॉप नोटिफिकेशन का समर्थन नहीं करता।'
          : 'This browser does not support Web Notifications.'
      );
      return;
    }
    const perm = await Notification.requestPermission();
    const granted = perm === 'granted';
    updatePrefs({ browserNotifications: granted });
    setActionMessage('');
    setAlertFeedback(
      granted
        ? lang === 'hi'
          ? 'ब्राउज़र अलर्ट सक्षम हैं।'
          : 'Browser alerts enabled.'
        : lang === 'hi'
          ? 'ब्राउज़र नोटिफिकेशन अनुमति अस्वीकृत।'
          : 'Browser notification permission was not granted.'
    );
  };

  const handleTriggerAlert = async () => {
    if (!alertEvaluation.shouldNotify) {
      setAlertFeedback(alertEvaluation.message);
      return;
    }

    if (
      prefs.browserNotifications &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      try {
        const notice = new Notification(`PureAir Winter Alert — ${hotspot.name}`, {
          body: alertEvaluation.message
        });
        if (!notice) return;
      } catch {
        // Ignore browser notification errors in restricted contexts.
      }
    }

    const res = await dispatchWinterAlert({
      subscriberId: prefs.emailOptIn.trim() || `family-${hotspot.id}`,
      cityId: hotspot.id,
      cityName: hotspot.name,
      signature: alertEvaluation.signature,
      cooldownMinutes: prefs.cooldownMinutes,
      message: alertEvaluation.message
    });

    updatePrefs({
      lastNotifiedAt: new Date().toISOString(),
      lastAlertSignature: alertEvaluation.signature
    });

    setAlertFeedback(res.dispatched ? res.message : `${alertEvaluation.message} (${res.message})`);
  };

  const handleArchiveReport = async () => {
    const reportPayload = {
      generatedAt: new Date().toISOString(),
      cityId: hotspot.id,
      cityName: hotspot.name,
      dataSource: isLive ? 'live' : 'reference-baseline',
      reliability: reliabilityStatus,
      aqiStandard: isLive ? liveBundle?.aqiStandard || 'Indian CPCB NAQI' : 'Indian CPCB NAQI',
      mainPollutant: activeMainPollutant || null,
      aqi: activeAqi,
      pm25: activePm25,
      pm10: activePm10,
      fogReport,
      safetyScore,
      stationSummary: stationComparison.summary,
      providerReadings: isLive ? liveBundle?.providerReadings || [] : []
    };

    const res = await archiveWinterReport(reportPayload);
    setAlertFeedback('');
    setActionMessage(res.key ? `${res.message} (${res.key})` : res.message);

    try {
      const blob = new Blob([JSON.stringify(reportPayload, null, 2)], {
        type: 'application/json'
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `pureair-winter-${hotspot.id}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      // Ignore download errors in headless environments.
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8 animate-fade-in">
      {/* ---- Header ---- */}
      <div className="rounded-3xl bg-white border border-slate-200/90 p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-teal-50 text-teal-900 border border-teal-200 mb-2">
              <CloudFog className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              {t('winter.badge')}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              {t('winter.title')}
            </h1>
            <p className="text-xs sm:text-sm text-slate-700 mt-1 max-w-2xl leading-relaxed">
              {t('winter.subtitle')} <strong>{hotspot.name}</strong>
            </p>
          </div>

          <button
            type="button"
            onClick={() => loadLiveTelemetry(hotspot)}
            disabled={loadingLive}
            className="px-5 py-3 rounded-2xl font-bold text-xs sm:text-sm bg-teal-700 hover:bg-teal-800 text-white transition flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 shrink-0"
          >
            <RefreshCw
              className={`w-4 h-4 ${loadingLive ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{loadingLive ? t('winter.refreshing') : t('winter.refresh')}</span>
          </button>
        </div>

        {loadingLive && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4 animate-spin text-teal-700" aria-hidden="true" />
            <span>{t('winter.loading')}</span>
          </div>
        )}

        {!loadingLive && !isLive && (
          <div
            role="status"
            className="mt-4 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('winter.liveUnavailable')}</span>
          </div>
        )}
      </div>

      {/* ---- All-India Dynamic Location Explorer (28 States & 8 UTs) ---- */}
      {onSelectHotspot && (
        <IndiaLocationExplorer hotspot={hotspot} onSelectHotspot={onSelectHotspot} />
      )}

      {/* ---- 1. Live AQI Monitoring + 2. Fog & Visibility + 3. Winter Safety Score ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Live AQI Card */}
        <section
          aria-labelledby="live-aqi-heading"
          className="rounded-3xl bg-white border border-slate-200/90 p-6 shadow-sm flex flex-col justify-between space-y-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2
                id="live-aqi-heading"
                className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2"
              >
                <Radio className="w-4 h-4 text-teal-700" aria-hidden="true" />
                {t('winter.liveAqiTitle')}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide border ${reliabilityTone}`}
              >
                {reliabilityStatus}
              </span>
            </div>

            {activeAqi !== null ? (
              <>
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="text-4xl font-black text-slate-900 font-mono">{activeAqi}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${aqiBand.badge}`}
                  >
                    {aqiBand.label}
                  </span>
                  <Provenance
                    variant={
                      isLive
                        ? liveBundle?.directStationAvailable
                          ? 'live'
                          : 'estimated'
                        : 'reference'
                    }
                  />
                </div>
                <div className="text-[11px] font-semibold text-slate-700 flex flex-wrap gap-x-3 gap-y-1">
                  <span>
                    <strong>{t('winter.aqiStandardLabel')}:</strong>{' '}
                    {isLive
                      ? liveBundle?.aqiStandard || 'Indian CPCB NAQI'
                      : 'Indian CPCB NAQI (Offline Baseline)'}
                  </span>
                  {activeMainPollutant && (
                    <span>
                      <strong>{t('winter.mainPollutant')}:</strong> {activeMainPollutant}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="p-3 rounded-2xl bg-slate-100 border border-slate-300 text-xs font-bold text-slate-800">
                Verified AQI data currently unavailable.
              </div>
            )}

            <dl className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <dt className="text-[11px] font-bold uppercase text-slate-600">PM2.5</dt>
                <dd className="text-lg font-black text-rose-700 mt-0.5">
                  {activePm25 !== null ? `${activePm25} µg/m³` : 'Unavailable'}
                </dd>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <dt className="text-[11px] font-bold uppercase text-slate-600">PM10</dt>
                <dd className="text-lg font-black text-amber-700 mt-0.5">
                  {activePm10 !== null ? `${activePm10} µg/m³` : 'Unavailable'}
                </dd>
              </div>
            </dl>

            {isLive && (
              <div className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1">
                <div>
                  <strong>{t('winter.pollutants')}:</strong> NO2 {liveBundle?.no2 ?? '—'} • O3{' '}
                  {liveBundle?.o3 ?? '—'} • SO2 {liveBundle?.so2 ?? '—'} • CO{' '}
                  {liveBundle?.co ?? '—'} µg/m³
                </div>
                {liveBundle?.nearestStationName && (
                  <div>
                    <strong>{t('winter.stationName')}:</strong> {liveBundle.nearestStationName} (
                    {liveBundle.nearestStationDistanceKm ?? 0} km)
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 text-xs text-slate-600 space-y-1">
            <div>
              <strong>{t('winter.lastUpdated')}:</strong>{' '}
              {isLive ? formatTimestamp(liveBundle?.observedAt) : 'Unavailable'}
            </div>
            <div>
              <strong>{t('winter.provider')}:</strong>{' '}
              {isLive ? liveBundle?.provider : 'No verified feed'}
            </div>
            {isLive && liveBundle?.stationCoverageNote && (
              <p className="text-[11px] text-slate-700 pt-0.5 font-medium">
                {liveBundle.stationCoverageNote}
              </p>
            )}
          </div>
        </section>

        {/* Fog & Visibility Tracker */}
        <section
          aria-labelledby="fog-tracker-heading"
          className="rounded-3xl bg-white border border-slate-200/90 p-6 shadow-sm flex flex-col justify-between space-y-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2
                id="fog-tracker-heading"
                className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2"
              >
                <Eye className="w-4 h-4 text-teal-700" aria-hidden="true" />
                {t('winter.fogTitle')}
              </h2>
              <Provenance variant={fogReport.visibilityMeasured ? 'live' : 'estimated'} />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-[11px] font-bold uppercase text-slate-600 block">
                  {t('winter.visibility')}
                </span>
                <span className="text-lg font-black text-slate-900 mt-0.5 block">
                  {fogReport.visibilityKm !== null ? `${fogReport.visibilityKm} km` : 'N/A'}
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-[11px] font-bold uppercase text-slate-600 block">
                  {t('winter.fogRisk')}
                </span>
                <span className="text-sm font-extrabold text-amber-900 mt-1 block">
                  {fogReport.fogRisk}
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-[11px] font-bold uppercase text-slate-600 flex items-center gap-1">
                  <Thermometer className="w-3 h-3" aria-hidden="true" />
                  Temp / RH
                </span>
                <span className="text-sm font-bold text-slate-900 mt-0.5 block">
                  {fogReport.temp ?? '—'}°C / {fogReport.humidity ?? '—'}%
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-[11px] font-bold uppercase text-slate-600 block">
                  {t('winter.dewPoint')}
                </span>
                <span className="text-sm font-bold text-slate-900 mt-0.5 block">
                  {fogReport.dewPointC !== null ? `${fogReport.dewPointC}°C` : '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 text-xs text-slate-700 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <Cloud className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              <span>
                {t('winter.weatherCondition')}: {fogReport.weatherCondition}
              </span>
            </div>
            <p className="text-[11px] text-slate-600">{fogReport.summary}</p>
          </div>
        </section>

        {/* Winter Safety Score */}
        <section
          aria-labelledby="safety-score-heading"
          className="rounded-3xl bg-white border border-slate-200/90 p-6 shadow-sm flex flex-col justify-between space-y-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2
                id="safety-score-heading"
                className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2"
              >
                <ShieldCheck className="w-4 h-4 text-teal-700" aria-hidden="true" />
                {t('winter.safetyTitle')}
              </h2>
              <Provenance variant="estimated" />
            </div>

            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-teal-50 border border-teal-200 flex flex-col items-center justify-center shrink-0">
                <span className="text-2xl font-black text-teal-900 font-mono">
                  {safetyScore.score}
                </span>
                <span className="text-[10px] font-bold text-teal-800">/ 100</span>
              </div>
              <div>
                <span className="text-sm font-extrabold text-slate-900 block">
                  {safetyScore.band}
                </span>
                <span className="text-[11px] text-slate-600 block">
                  {t('winter.confidence')}: <strong>{safetyScore.confidence}</strong>
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-700 leading-relaxed">{safetyScore.explanation}</p>
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-1.5">
            {safetyScore.factors.map((factor) => (
              <div key={factor.id} className="flex items-center justify-between text-[11px] gap-2">
                <span className="text-slate-700 font-medium truncate">
                  {factor.label} ({factor.weightPercent}%)
                </span>
                <span className="font-mono font-bold text-slate-900 shrink-0">
                  {factor.subScore}/100 ({factor.provenance})
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* ---- Provider & AQI Standard Comparison (Never Mixed) ---- */}
      {isLive &&
        Array.isArray(liveBundle?.providerReadings) &&
        liveBundle.providerReadings.length > 0 && (
          <section
            aria-labelledby="source-comparison-heading"
            className="rounded-3xl bg-white border border-slate-200/90 p-6 sm:p-8 shadow-sm space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="source-comparison-heading"
                className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2"
              >
                <Radio className="w-5 h-5 text-teal-700" aria-hidden="true" />
                {t('winter.sourceComparisonTitle')}
              </h2>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 border border-slate-200">
                {liveBundle.directStationAvailable
                  ? 'Physical station feed active'
                  : 'No local CAAQMS station • Estimate + scale comparison'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {liveBundle.providerReadings.map((reading) => {
                const isCpcbScale = reading.aqiStandard === 'Indian CPCB NAQI';
                const cpcbCategory = isCpcbScale ? getCpcbAqiCategory(reading.aqi, lang) : null;
                return (
                  <article
                    key={`${reading.provider}-${reading.aqiStandard}`}
                    className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-3 text-xs"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-bold text-slate-900 leading-snug">
                          {reading.provider}
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-white text-slate-800 border border-slate-300 shrink-0">
                          {reading.reliability}
                        </span>
                      </div>

                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="text-2xl font-black font-mono text-slate-900">
                          {reading.aqi ?? 'N/A'}
                        </span>
                        <span className="text-[11px] font-bold text-teal-900">
                          {reading.aqiStandard}
                        </span>
                        {cpcbCategory ? (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${cpcbCategory.badge}`}
                          >
                            {cpcbCategory.label}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-slate-100 text-slate-800 border-slate-300">
                            US EPA Scale (Separate)
                          </span>
                        )}
                      </div>

                      <dl className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                        <div>
                          <dt className="font-bold text-slate-600">{t('winter.mainPollutant')}</dt>
                          <dd>{reading.mainPollutant || '—'}</dd>
                        </div>
                        <div>
                          <dt className="font-bold text-slate-600">PM2.5 / PM10</dt>
                          <dd>
                            {reading.pm25 ?? '—'} / {reading.pm10 ?? '—'} µg/m³
                          </dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="font-bold text-slate-600">{t('winter.stationName')}</dt>
                          <dd>
                            {reading.stationName || '—'}
                            {Number.isFinite(reading.distanceKm)
                              ? ` (${reading.distanceKm} km)`
                              : ''}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="pt-2 border-t border-slate-200 text-[11px] text-slate-600 space-y-1">
                      <div>
                        <strong>{t('winter.lastUpdated')}:</strong>{' '}
                        {formatTimestamp(reading.observedAt)}
                      </div>
                      {reading.methodologyNote && (
                        <p className="text-slate-700 leading-relaxed">{reading.methodologyNote}</p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

      {/* ---- 4. Smart Outdoor Activity Planner ---- */}
      <section
        aria-labelledby="activity-planner-heading"
        className="rounded-3xl bg-white border border-slate-200/90 p-6 sm:p-8 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="activity-planner-heading"
            className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2"
          >
            <Activity className="w-5 h-5 text-teal-700" aria-hidden="true" />
            {t('winter.activityTitle')}
          </h2>
          <Provenance variant="advisory" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {activityPlan.map((item) => {
            const badgeStyle =
              item.suitabilityTone === 'emerald'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : item.suitabilityTone === 'amber'
                  ? 'bg-amber-50 text-amber-900 border-amber-200'
                  : 'bg-rose-50 text-rose-900 border-rose-200';
            return (
              <article
                key={item.id}
                className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900">{item.label}</h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeStyle}`}
                    >
                      {item.suitability}
                    </span>
                  </div>
                  <div className="text-xs text-teal-900 font-semibold">
                    {t('winter.bestWindow')}: {item.bestWindow}
                  </div>
                  <ul className="space-y-1 text-[11px] text-slate-700 list-disc pl-4 m-0">
                    {item.risks.map((risk) => (
                      <li key={risk}>{risk}</li>
                    ))}
                  </ul>
                </div>

                <div className="pt-2 border-t border-slate-200 space-y-1">
                  {item.precautions.map((tip) => (
                    <p
                      key={tip}
                      className="text-[11px] text-slate-800 font-medium flex items-start gap-1.5"
                    >
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{tip}</span>
                    </p>
                  ))}
                </div>
              </article>
            );
          })}
        </div>

        {activityPlan[0]?.disclaimer && (
          <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
            {activityPlan[0].disclaimer}
          </p>
        )}
      </section>

      {/* ---- Interactive India AQI & Station Map ---- */}
      <IndiaStationMap
        hotspot={hotspot}
        stations={stationComparison.stations}
        activeAqi={activeAqi}
        onSelectStationLocation={
          onSelectHotspot
            ? (station) => {
                if (Number.isFinite(Number(station.lat)) && Number.isFinite(Number(station.lon))) {
                  onSelectHotspot(
                    buildDynamicCityRecord({
                      id: station.id,
                      name: station.name.replace(/ \(Local Grid\)$/, ''),
                      state: hotspot.state,
                      lat: Number(station.lat),
                      lon: Number(station.lon),
                      source: station.provider
                    })
                  );
                }
              }
            : undefined
        }
      />

      {/* ---- 5. Clear Air Window (Nearby Station Comparison) ---- */}
      <section
        aria-labelledby="stations-heading"
        className="rounded-3xl bg-white border border-slate-200/90 p-6 sm:p-8 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="stations-heading"
            className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2"
          >
            <Compass className="w-5 h-5 text-teal-700" aria-hidden="true" />
            {t('winter.stationsTitle')}
          </h2>
          <Provenance variant={stationComparison.trustedCount > 0 ? 'live' : 'advisory'} />
        </div>

        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-start gap-2 ${
            stationComparison.hasSafeArea
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <MapPin className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{stationComparison.summary}</span>
        </div>

        {stationComparison.stations.length === 0 ? (
          <p className="text-xs text-slate-600 py-4 text-center bg-slate-50 rounded-2xl border border-slate-200">
            {t('winter.stationsEmpty')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <th scope="col" className="py-2.5 pr-4 font-bold">
                    {t('winter.colStation')}
                  </th>
                  <th scope="col" className="py-2.5 pr-4 font-bold">
                    {t('winter.colDistance')}
                  </th>
                  <th scope="col" className="py-2.5 pr-4 font-bold">
                    {t('winter.colAqi')}
                  </th>
                  <th scope="col" className="py-2.5 pr-4 font-bold">
                    {t('winter.colReported')}
                  </th>
                  <th scope="col" className="py-2.5 font-bold">
                    {t('winter.colQuality')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stationComparison.stations.map((st) => (
                  <tr key={st.id}>
                    <td className="py-3 pr-4">
                      <span className="font-bold text-slate-900 block">{st.name}</span>
                      <span className="text-[11px] text-slate-600">{st.provider}</span>
                    </td>
                    <td className="py-3 pr-4 font-mono text-slate-800">
                      {st.distanceKm !== null ? `${st.distanceKm} km` : '—'}
                    </td>
                    <td className="py-3 pr-4 font-mono">
                      {st.aqi !== null ? (
                        <span className="font-bold text-slate-900">
                          AQI {st.aqi}{' '}
                          <span className="text-slate-600 font-normal">
                            ({st.pm25 ?? '—'} µg/m³)
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-600">Missing</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-slate-700">
                      {formatTimestamp(st.lastReportedAt)}
                      {st.ageMinutes !== null ? ` (${st.ageMinutes}m ago)` : ''}
                    </td>
                    <td className="py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${
                          st.safeToTrust
                            ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                            : 'bg-rose-50 text-rose-900 border-rose-200'
                        }`}
                      >
                        {st.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ---- 6. Smart Winter Recommendations + 7. Smart Notifications & AWS ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Smart Recommendations */}
        <section
          aria-labelledby="recs-heading"
          className="lg:col-span-6 rounded-3xl bg-white border border-slate-200/90 p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="recs-heading"
              className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-teal-700" aria-hidden="true" />
              {t('winter.recsTitle')}
            </h2>
            <Provenance variant="advisory" />
          </div>

          <div className="flex items-center gap-3">
            <label htmlFor={focusSelectId} className="text-xs font-bold text-slate-800 shrink-0">
              {t('winter.focusLabel')}
            </label>
            <select
              id={focusSelectId}
              value={focusGroup}
              onChange={(e) => setFocusGroup(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900"
            >
              <option value="family">{lang === 'hi' ? 'सामान्य परिवार' : 'General Family'}</option>
              <option value="children">
                {lang === 'hi' ? 'बच्चे / स्कूल यात्रा' : 'Children / School Run'}
              </option>
              <option value="seniors">{lang === 'hi' ? 'बुजुर्ग सदस्य' : 'Elderly / Seniors'}</option>
              <option value="commuter">{lang === 'hi' ? 'दैनिक यात्री' : 'Daily Commuter'}</option>
            </select>
          </div>

          <div className="p-3.5 rounded-2xl bg-teal-50 border border-teal-200 text-xs font-bold text-teal-900">
            {recommendations.headline}
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <h3 className="font-bold text-slate-900 mb-1.5">{t('winter.indoorAlt')}</h3>
              <ul className="space-y-1.5 list-disc pl-4 text-slate-700">
                {recommendations.indoorAlternatives.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="font-bold text-slate-900 mb-1.5">{t('winter.protectionTips')}</h3>
              <ul className="space-y-1.5 list-disc pl-4 text-slate-700">
                {[...recommendations.personalizedActions, ...recommendations.protectionTips].map(
                  (tip) => (
                    <li key={tip}>{tip}</li>
                  )
                )}
              </ul>
            </div>
          </div>
        </section>

        {/* Smart Notifications & AWS Sync */}
        <section
          aria-labelledby="alerts-heading"
          className="lg:col-span-6 rounded-3xl bg-white border border-slate-200/90 p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="alerts-heading"
              className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2"
            >
              {prefs.enabled ? (
                <Bell className="w-4 h-4 text-teal-700" aria-hidden="true" />
              ) : (
                <BellOff className="w-4 h-4 text-slate-500" aria-hidden="true" />
              )}
              {t('winter.alertsTitle')}
            </h2>
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 border border-slate-200">
              {awsStatus.awsConfigured ? `AWS: ${awsStatus.mode}` : 'Local mode'}
            </span>
          </div>

          <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <label htmlFor={`${aqiThreshId}-enable`} className="text-xs font-bold text-slate-900">
              {t('winter.alertsEnable')}
            </label>
            <input
              id={`${aqiThreshId}-enable`}
              type="checkbox"
              checked={prefs.enabled}
              onChange={(e) => updatePrefs({ enabled: e.target.checked })}
              className="w-4 h-4 accent-teal-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label htmlFor={aqiThreshId} className="block font-bold text-slate-800 mb-1">
                {t('winter.aqiThreshold')}
              </label>
              <input
                id={aqiThreshId}
                type="number"
                min={50}
                max={500}
                step={10}
                value={prefs.aqiThreshold}
                onChange={(e) => updatePrefs({ aqiThreshold: Number(e.target.value) || 200 })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono"
              />
            </div>

            <div>
              <label htmlFor={fogThreshId} className="block font-bold text-slate-800 mb-1">
                {t('winter.fogThreshold')}
              </label>
              <input
                id={fogThreshId}
                type="number"
                min={0.1}
                max={10}
                step={0.1}
                value={prefs.fogVisibilityThresholdKm}
                onChange={(e) =>
                  updatePrefs({ fogVisibilityThresholdKm: Number(e.target.value) || 1.0 })
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono"
              />
            </div>

            <div>
              <label htmlFor={cooldownId} className="block font-bold text-slate-800 mb-1">
                {t('winter.cooldown')}
              </label>
              <input
                id={cooldownId}
                type="number"
                min={15}
                max={1440}
                step={15}
                value={prefs.cooldownMinutes}
                onChange={(e) => updatePrefs({ cooldownMinutes: Number(e.target.value) || 120 })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono"
              />
            </div>
          </div>

          <div className="text-xs">
            <label htmlFor={emailId} className="block font-bold text-slate-800 mb-1">
              {lang === 'hi' ? 'वैकल्पिक सब्सक्राइबर आईडी / ईमेल' : 'Optional Subscriber ID / Email'}
            </label>
            <input
              id={emailId}
              type="text"
              placeholder="family@example.com"
              value={prefs.emailOptIn}
              onChange={(e) => updatePrefs({ emailOptIn: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900"
            />
          </div>

          <div
            className={`p-3 rounded-2xl border text-xs flex items-start gap-2 ${
              alertEvaluation.severity === 'critical'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : alertEvaluation.severity === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{alertEvaluation.message}</span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSavePrefs}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-teal-700 hover:bg-teal-800 text-white transition"
            >
              {t('winter.savePrefs')}
            </button>
            <button
              type="button"
              onClick={handleTriggerAlert}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white transition"
            >
              {t('winter.testAlert')}
            </button>
            <button
              type="button"
              onClick={handleEnableBrowserNotifications}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 transition"
            >
              {t('winter.enableBrowserNotif')}
            </button>
            <button
              type="button"
              onClick={handleArchiveReport}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 transition flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('winter.exportReport')}</span>
            </button>
          </div>

          {(actionMessage || alertFeedback) && (
            <p role="status" aria-live="polite" className="text-xs font-semibold text-teal-900">
              {alertFeedback || actionMessage}
            </p>
          )}

          <div className="pt-2 border-t border-slate-200">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5 mb-2">
              <HeartPulse className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              {t('winter.awsArchitecture')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(awsStatus.services).map(([name, active]) => (
                <span
                  key={name}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                    active
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {name}: {active ? 'connected' : 'standby'}
                </span>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
