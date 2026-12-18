import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Compass, Loader2, LocateFixed, MapPin, Search } from 'lucide-react';
import {
  buildDynamicCityRecord,
  INDIA_STATES_AND_UTS,
  loadRecentLocations,
  POPULAR_INDIA_LOCATIONS,
  saveRecentLocation
} from '../services/indiaLocations.js';
import { reverseGeocodeIndia, searchAllIndiaLocations } from '../services/winterService.js';
import { haversineKm } from '../services/winter/stationComparison.js';
import { useLanguage } from '../i18n/languageContext.js';

/**
 * All-India location search, state/district/city browser, geolocation detector,
 * recent searches, and popular locations.
 *
 * @param {object} props
 * @param {import('../types').CityRecord} props.hotspot
 * @param {(city: import('../types').CityRecord) => void} props.onSelectHotspot
 */
export default function IndiaLocationExplorer({ hotspot, onSelectHotspot }) {
  const { t, lang } = useLanguage();
  const [query, setQuery] = useState('');
  const [selectedStateCode, setSelectedStateCode] = useState('');
  const [selectedLocationName, setSelectedLocationName] = useState('');
  const [results, setResults] = useState(
    /** @type {import('../services/winter/locationClient.js').DynamicLocationResult[]} */ ([])
  );
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [recentLocations, setRecentLocations] = useState(() => loadRecentLocations());

  const searchId = useId();
  const stateId = useId();
  const districtId = useId();
  const abortRef = useRef(/** @type {AbortController|null} */ (null));

  const selectedState = useMemo(
    () => INDIA_STATES_AND_UTS.find((s) => s.code === selectedStateCode) || null,
    [selectedStateCode]
  );

  // Nearby hubs across all 28 States + 8 UTs relative to current hotspot
  const nearbyLocations = useMemo(() => {
    const all = INDIA_STATES_AND_UTS.flatMap((s) =>
      s.locations.map((loc) => ({
        name: loc.name,
        state: s.name,
        district: loc.district,
        lat: loc.lat,
        lon: loc.lon,
        distanceKm: haversineKm(hotspot.lat, hotspot.lon, loc.lat, loc.lon)
      }))
    );
    const filtered = all.filter((item) => item.distanceKm > 1);
    Reflect.apply(Array.prototype.sort, filtered, [(a, b) => a.distanceKm - b.distanceKm]);
    return filtered.slice(0, 5);
  }, [hotspot.lat, hotspot.lon]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    const timer = setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setSearching(true);
      setSearchError('');

      searchAllIndiaLocations(trimmed, {
        state: selectedState?.name || '',
        signal: controller.signal
      })
        .then((res) => {
          if (res.error === 'aborted') return res;
          setSearching(false);
          if (!res.ok) {
            setSearchError(res.error || 'Search unavailable.');
            setResults([]);
          } else {
            setResults(res.results || []);
          }
          return res;
        })
        .catch(() => {
          setSearching(false);
          setSearchError('Could not query Indian locations.');
          return null;
        });
    }, 350);

    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [query, selectedState]);

  const handlePickLocation = (loc) => {
    const record = buildDynamicCityRecord(loc);
    saveRecentLocation({
      id: record.id,
      name: record.name,
      state: record.state,
      district: record.district,
      locality: record.locality,
      lat: record.lat,
      lon: record.lon
    });
    setRecentLocations(loadRecentLocations());
    onSelectHotspot(record);
    setResults([]);
  };

  const handleDetectLocation = () => {
    setGeoError('');
    if (!navigator.geolocation) {
      setGeoError(
        lang === 'hi'
          ? 'इस ब्राउज़र में जियोलोकेशन उपलब्ध नहीं है।'
          : 'Geolocation is not supported in this browser.'
      );
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude);
        const lon = Number(pos.coords.longitude);
        const rev = await reverseGeocodeIndia(lat, lon);
        setLocating(false);
        if (rev.ok && rev.location) {
          handlePickLocation(rev.location);
        } else {
          handlePickLocation({
            name: `Current Location (${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E)`,
            state: 'India',
            lat,
            lon,
            source: 'Device GPS'
          });
        }
      },
      (err) => {
        setLocating(false);
        setGeoError(
          err?.code === 1
            ? lang === 'hi'
              ? 'स्थान अनुमति अस्वीकृत। कृपया ऊपर शहर, कस्बा या जिला खोजें।'
              : 'Location permission denied. Search any Indian city, town, or district above.'
            : lang === 'hi'
              ? 'वर्तमान स्थान पता नहीं चल सका।'
              : 'Could not determine current location.'
        );
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  return (
    <section
      aria-labelledby="all-india-explorer-heading"
      className="rounded-3xl bg-white border border-slate-200/90 p-5 sm:p-6 shadow-sm space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2
            id="all-india-explorer-heading"
            className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2"
          >
            <Compass className="w-4 h-4 text-teal-700" aria-hidden="true" />
            {t('winter.allIndiaSearchTitle')}
          </h2>
          {hotspot.isDynamicLocation && hotspot.nearestReferenceCity && (
            <p className="text-[11px] text-slate-600 mt-0.5">
              {hotspot.district ? `${hotspot.district}, ` : ''}
              {hotspot.state} • Nearest baseline reference: {hotspot.nearestReferenceCity} (
              {hotspot.nearestReferenceDistanceKm} km)
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={handleDetectLocation}
          disabled={locating}
          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-200 transition flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
        >
          {locating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" aria-hidden="true" />
          ) : (
            <LocateFixed className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
          )}
          <span>{t('winter.detectLocation')}</span>
        </button>
      </div>

      {/* Dynamic search + State + District/City filters */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-6 relative">
          <label htmlFor={searchId} className="sr-only">
            {t('winter.searchPlaceholder')}
          </label>
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" aria-hidden="true" />
          <input
            id={searchId}
            type="text"
            value={query}
            onChange={(e) => {
              const val = e.target.value;
              setQuery(val);
              if (val.trim().length < 2) {
                setResults([]);
                setSearching(false);
                setSearchError('');
              }
            }}
            placeholder={t('winter.searchPlaceholder')}
            className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 outline-none focus:border-teal-600"
          />
          {searching && (
            <Loader2
              className="w-4 h-4 animate-spin text-teal-700 absolute right-3 top-3"
              aria-hidden="true"
            />
          )}
        </div>

        <div className="md:col-span-3">
          <label htmlFor={stateId} className="sr-only">
            {t('winter.stateFilter')}
          </label>
          <select
            id={stateId}
            value={selectedStateCode}
            onChange={(e) => {
              const code = e.target.value;
              setSelectedStateCode(code);
              setSelectedLocationName('');
              const st = INDIA_STATES_AND_UTS.find((item) => item.code === code);
              if (st && st.locations[0] && query.trim().length < 2) {
                handlePickLocation({
                  name: st.locations[0].name,
                  state: st.name,
                  district: st.locations[0].district,
                  lat: st.locations[0].lat,
                  lon: st.locations[0].lon,
                  source: 'India State Directory'
                });
              }
            }}
            className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-xs sm:text-sm font-medium text-slate-900"
          >
            <option value="">{t('winter.allStates')}</option>
            {INDIA_STATES_AND_UTS.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name} ({s.type === 'ut' ? 'UT' : 'State'})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label htmlFor={districtId} className="sr-only">
            {t('winter.districtFilter')}
          </label>
          <select
            id={districtId}
            value={selectedLocationName}
            disabled={!selectedState}
            onChange={(e) => {
              const locName = e.target.value;
              setSelectedLocationName(locName);
              const match = selectedState?.locations.find((l) => l.name === locName);
              if (match && selectedState) {
                handlePickLocation({
                  name: match.name,
                  state: selectedState.name,
                  district: match.district,
                  lat: match.lat,
                  lon: match.lon,
                  source: 'India District Directory'
                });
              }
            }}
            className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-xs sm:text-sm font-medium text-slate-900 disabled:opacity-60"
          >
            <option value="">{t('winter.districtFilter')}</option>
            {(selectedState?.locations || []).map((loc) => (
              <option key={loc.name} value={loc.name}>
                {loc.name} ({loc.district})
              </option>
            ))}
          </select>
        </div>
      </div>

      {geoError && (
        <p
          role="alert"
          className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2"
        >
          {geoError}
        </p>
      )}

      {searchError && (
        <p
          role="alert"
          className="text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"
        >
          {searchError}
        </p>
      )}

      {/* Autocomplete search results */}
      {results.length > 0 && (
        <ul
          aria-label="All-India search suggestions"
          className="grid grid-cols-1 sm:grid-cols-2 gap-2 list-none p-0 m-0 max-h-60 overflow-y-auto"
        >
          {results.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  handlePickLocation(item);
                }}
                className="w-full text-left p-2.5 rounded-xl bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 transition flex items-start gap-2"
              >
                <MapPin className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-900 block truncate">
                    {item.name}
                    {item.nameHi ? ` (${item.nameHi})` : ''}
                  </span>
                  <span className="text-[11px] text-slate-600 block truncate">
                    {[item.district, item.state].filter(Boolean).join(', ')} • {item.source}
                  </span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {!searching && query.trim().length >= 2 && results.length === 0 && !searchError && (
        <p className="text-xs text-slate-600">
          {lang === 'hi'
            ? `"${query.trim()}" के लिए कोई भारतीय स्थान नहीं मिला।`
            : `No matching Indian locations found for "${query.trim()}".`}
        </p>
      )}

      {/* Nearby, Recent & Popular quick chips */}
      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mr-1">
            {t('winter.nearbyLocations')}:
          </span>
          {nearbyLocations.map((loc) => (
            <button
              key={`${loc.name}-${loc.state}`}
              type="button"
              onClick={() => handlePickLocation(loc)}
              className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 transition"
            >
              {loc.name} ({loc.distanceKm} km)
            </button>
          ))}
        </div>

        {recentLocations.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mr-1">
              {t('winter.recentSearches')}:
            </span>
            {recentLocations.map((loc) => (
              <button
                key={`recent-${loc.id}`}
                type="button"
                onClick={() => handlePickLocation(loc)}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 transition"
              >
                {loc.name}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mr-1">
            {t('winter.popularLocations')}:
          </span>
          {POPULAR_INDIA_LOCATIONS.slice(0, 8).map((loc) => (
            <button
              key={`pop-${loc.name}`}
              type="button"
              onClick={() => handlePickLocation(loc)}
              className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition"
            >
              {loc.name}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
