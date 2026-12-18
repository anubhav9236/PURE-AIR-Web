import { useMemo, useState } from 'react';
import { MapPin, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { useLanguage } from '../i18n/languageContext.js';
import { getCpcbAqiCategory } from '../services/telemetryService';

const LON_MIN = 68.0;
const LON_MAX = 97.6;
const LAT_MIN = 6.5;
const LAT_MAX = 37.5;

/** Simplified India geographic boundary polygon in (lon, lat) coordinates. */
const INDIA_OUTLINE_COORDS = [
  [74.4, 37.0],
  [77.8, 35.6],
  [79.2, 34.0],
  [78.9, 31.4],
  [81.0, 30.2],
  [80.2, 28.8],
  [84.5, 27.4],
  [88.2, 27.9],
  [88.9, 26.8],
  [91.7, 27.9],
  [96.0, 29.1],
  [97.3, 28.0],
  [95.2, 26.6],
  [94.4, 24.4],
  [93.0, 22.1],
  [92.3, 23.7],
  [90.2, 25.2],
  [88.8, 25.2],
  [89.0, 21.8],
  [87.2, 21.5],
  [85.2, 19.3],
  [83.3, 17.7],
  [81.2, 16.2],
  [80.3, 13.1],
  [79.8, 10.3],
  [77.5, 8.1],
  [76.2, 9.9],
  [74.8, 12.9],
  [73.8, 15.5],
  [72.8, 19.1],
  [72.6, 21.6],
  [70.2, 20.9],
  [68.6, 23.6],
  [70.9, 24.7],
  [70.2, 27.5],
  [72.8, 29.9],
  [74.5, 31.6],
  [73.8, 34.4],
  [74.4, 37.0]
];

function projectPoint(lat, lon) {
  const x = ((lon - LON_MIN) / (LON_MAX - LON_MIN)) * 100;
  const y = ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * 100;
  return {
    xPct: Math.max(2, Math.min(98, x)),
    yPct: Math.max(2, Math.min(98, y))
  };
}

function markerColor(aqi, safeToTrust) {
  if (!safeToTrust || aqi === null || aqi === undefined) return '#64748b';
  if (aqi <= 50) return '#10b981';
  if (aqi <= 100) return '#84cc16';
  if (aqi <= 200) return '#f59e0b';
  if (aqi <= 300) return '#f97316';
  if (aqi <= 400) return '#ef4444';
  return '#7f1d1d';
}

/**
 * Interactive India AQI & Station Map (CSP-safe SVG + accessible station pins).
 *
 * @param {object} props
 * @param {import('../types').CityRecord} props.hotspot
 * @param {import('../types').MonitoringStation[]} props.stations
 * @param {number|null} props.activeAqi
 * @param {(station: import('../types').MonitoringStation) => void} [props.onSelectStationLocation]
 */
export default function IndiaStationMap({ hotspot, stations, activeAqi, onSelectStationLocation }) {
  const { t, lang } = useLanguage();
  const [zoom, setZoom] = useState(1);
  const [selectedStationId, setSelectedStationId] = useState(/** @type {string|null} */ (null));

  const outlinePath = useMemo(() => {
    return INDIA_OUTLINE_COORDS.map(([lon, lat], idx) => {
      const { xPct, yPct } = projectPoint(lat, lon);
      return `${idx === 0 ? 'M' : 'L'} ${xPct.toFixed(2)} ${yPct.toFixed(2)}`;
    }).join(' ');
  }, []);

  const validStations = useMemo(
    () =>
      (stations || []).filter(
        (s) =>
          Number.isFinite(Number(s.lat)) &&
          Number.isFinite(Number(s.lon)) &&
          Number(s.lat) >= LAT_MIN &&
          Number(s.lat) <= LAT_MAX
      ),
    [stations]
  );

  const selectedStation = useMemo(
    () => validStations.find((s) => s.id === selectedStationId) || validStations[0] || null,
    [validStations, selectedStationId]
  );

  const centerPos = projectPoint(hotspot.lat, hotspot.lon);
  const activeBand = getCpcbAqiCategory(activeAqi ?? hotspot.aqi, lang);

  // Compute CSS transform origin around selected location when zoomed in
  const transformStyle =
    zoom === 1
      ? {}
      : {
          transform: `scale(${zoom})`,
          transformOrigin: `${centerPos.xPct}% ${centerPos.yPct}%`
        };

  return (
    <section
      aria-labelledby="india-map-heading"
      className="rounded-3xl bg-white border border-slate-200/90 p-5 sm:p-6 shadow-sm space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="india-map-heading"
            className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2"
          >
            <MapPin className="w-4 h-4 text-teal-700" aria-hidden="true" />
            {t('winter.mapTitle')}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">{t('winter.mapHint')}</p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3.2, Number((z + 0.7).toFixed(1))))}
            aria-label="Zoom in map"
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 transition"
          >
            <ZoomIn className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.7).toFixed(1))))}
            aria-label="Zoom out map"
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 transition"
          >
            <ZoomOut className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-label="Reset map zoom"
            className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 border border-slate-200 transition flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{zoom}x</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 relative w-full aspect-[10/11] max-h-[440px] rounded-2xl bg-sky-50/70 border border-slate-200 overflow-hidden">
          <div className="w-full h-full transition-transform duration-300" style={transformStyle}>
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="w-full h-full block"
              aria-hidden="true"
            >
              {/* Lat/Lon graticule lines */}
              {[25, 50, 75].map((pos) => (
                <g key={pos}>
                  <line x1="0" y1={pos} x2="100" y2={pos} stroke="#cbd5e1" strokeWidth="0.25" />
                  <line x1={pos} y1="0" x2={pos} y2="100" stroke="#cbd5e1" strokeWidth="0.25" />
                </g>
              ))}
              <path
                d={outlinePath}
                fill="#f8fafc"
                stroke="#0f766e"
                strokeWidth="0.6"
                strokeLinejoin="round"
              />
            </svg>

            {/* Selected location pin */}
            <div
              style={{ left: `${centerPos.xPct}%`, top: `${centerPos.yPct}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
            >
              <span
                className="block w-5 h-5 rounded-full border-2 border-white shadow-md"
                style={{ backgroundColor: activeBand.color }}
              />
            </div>

            {/* Interactive station markers */}
            {validStations.map((st) => {
              const pos = projectPoint(Number(st.lat), Number(st.lon));
              const isSelected = selectedStation?.id === st.id;
              const color = markerColor(st.aqi, st.safeToTrust);
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedStationId(st.id)}
                  style={{ left: `${pos.xPct}%`, top: `${pos.yPct}%`, backgroundColor: color }}
                  aria-label={`${st.name}, AQI ${st.aqi ?? 'unavailable'}, ${st.distanceKm ?? '?'} km`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white shadow transition-transform ${
                    isSelected ? 'scale-125 ring-2 ring-teal-700 z-10' : 'hover:scale-125'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Station inspection card & AQI legend */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block">
              {hotspot.name} ({hotspot.lat.toFixed(2)}°N, {hotspot.lon.toFixed(2)}°E)
            </span>

            {selectedStation ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900">{selectedStation.name}</h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                      selectedStation.safeToTrust
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                        : 'bg-rose-50 text-rose-900 border-rose-200'
                    }`}
                  >
                    {selectedStation.status}
                  </span>
                </div>
                <p className="text-xs text-slate-700">
                  <strong>AQI:</strong> {selectedStation.aqi ?? 'Unavailable'} •{' '}
                  <strong>PM2.5:</strong>{' '}
                  {selectedStation.pm25 !== null ? `${selectedStation.pm25} µg/m³` : '—'}
                </p>
                <p className="text-xs text-slate-700">
                  <strong>Distance:</strong>{' '}
                  {selectedStation.distanceKm !== null ? `${selectedStation.distanceKm} km` : '—'} •{' '}
                  <strong>Source:</strong> {selectedStation.provider}
                </p>
                {onSelectStationLocation && selectedStation.distanceKm !== 0 && (
                  <button
                    type="button"
                    onClick={() => onSelectStationLocation(selectedStation)}
                    className="mt-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-teal-700 hover:bg-teal-800 text-white transition"
                  >
                    {lang === 'hi' ? 'इस स्टेशन को चुनें' : 'Focus This Station'}
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-600">
                {lang === 'hi'
                  ? 'स्टेशन विवरण देखने के लिए डेटा रीफ़्रेश करें।'
                  : 'Refresh live feed to plot nearby monitoring stations.'}
              </p>
            )}
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block">
              Indian CPCB NAQI Legend
            </span>
            <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-800">
              {[
                { label: '0-50 Good', color: '#10b981' },
                { label: '51-100 Satisfactory', color: '#84cc16' },
                { label: '101-200 Moderate', color: '#f59e0b' },
                { label: '201-300 Poor', color: '#f97316' },
                { label: '301-400 Very Poor', color: '#ef4444' },
                { label: '401-500 Severe', color: '#7f1d1d' },
                { label: 'Stale / Missing', color: '#64748b' }
              ].map((item) => (
                <span key={item.label} className="flex items-center gap-1.5 font-medium">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  {item.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
