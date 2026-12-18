import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildDynamicCityRecord,
  INDIA_STATES_AND_UTS,
  loadRecentLocations,
  saveRecentLocation
} from '../../src/services/indiaLocations.js';
import { reverseGeocodeIndia, searchAllIndiaLocations } from '../../src/services/winterService.js';
import { geocodeIndiaLocation, reverseGeocodeCoords } from '../../server/locationApi.js';
import { handleWinterApi } from '../../server/winterApi.js';

function createMockRes() {
  const out = { status: 0, headers: {}, body: '' };
  return {
    out,
    writeHead(status, headers) {
      out.status = status;
      out.headers = headers;
    },
    end(chunk) {
      out.body = String(chunk || '');
    }
  };
}

describe('All-India States, UTs & Dynamic Records', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('covers all 28 Indian states and 8 Union Territories', () => {
    const states = INDIA_STATES_AND_UTS.filter((s) => s.type === 'state');
    const uts = INDIA_STATES_AND_UTS.filter((s) => s.type === 'ut');
    expect(states).toHaveLength(28);
    expect(uts).toHaveLength(8);
    expect(INDIA_STATES_AND_UTS).toHaveLength(36);
  });

  it('builds dynamic CityRecords with nearest baseline metadata for UP towns & localities', () => {
    const kalyanpur = buildDynamicCityRecord({
      name: 'Kalyanpur, Kanpur',
      state: 'Uttar Pradesh',
      district: 'Kanpur Nagar',
      locality: 'Kalyanpur',
      lat: 26.5037,
      lon: 80.2526,
      source: 'OpenStreetMap Nominatim'
    });
    expect(kalyanpur.isDynamicLocation).toBe(true);
    expect(kalyanpur.state).toBe('Uttar Pradesh');
    expect(kalyanpur.nearestReferenceCity).toBeTruthy();
    expect(kalyanpur.nearestReferenceDistanceKm).toBeGreaterThan(0);

    const kannauj = buildDynamicCityRecord({
      name: 'Kannauj',
      state: 'Uttar Pradesh',
      district: 'Kannauj',
      lat: 27.0552,
      lon: 79.9181
    });
    expect(kannauj.name).toBe('Kannauj');
    expect(kannauj.lat).toBeCloseTo(27.0552, 3);
    expect(kannauj.aqi).toBeNull();
    expect(kannauj.pm25).toBeNull();
    expect(kalyanpur.aqi).toBeNull();
    expect(kalyanpur.nearestReferenceCity).toBeTruthy();

    const khudlapur = buildDynamicCityRecord({
      name: 'Khudlapur',
      nameHi: 'खुदलापुर',
      state: 'Uttar Pradesh',
      district: 'Kannauj',
      lat: 27.1024,
      lon: 79.7509
    });
    expect(khudlapur.nameHi).toBe('खुदलापुर');
    expect(khudlapur.aqi).toBeNull();
  });

  it('persists and deduplicates recent searches', () => {
    saveRecentLocation({
      id: 'kanpur',
      name: 'Kanpur',
      state: 'Uttar Pradesh',
      lat: 26.45,
      lon: 80.33
    });
    saveRecentLocation({
      id: 'kannauj',
      name: 'Kannauj',
      state: 'Uttar Pradesh',
      lat: 27.05,
      lon: 79.91
    });
    saveRecentLocation({
      id: 'kanpur-2',
      name: 'Kanpur',
      state: 'Uttar Pradesh',
      lat: 26.45,
      lon: 80.33
    });
    const list = loadRecentLocations();
    expect(list).toHaveLength(2);
    expect(list[0].name).toBe('Kanpur');
  });
});

describe('Backend All-India Geocoding & Reverse Geocoding', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns Nominatim results for specific localities like Kalyanpur, Kanpur', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [
          {
            place_id: 101,
            name: 'Kalyanpur',
            display_name: 'Kalyanpur, Kanpur, Kanpur Nagar, Uttar Pradesh, India',
            lat: '26.5037',
            lon: '80.2526',
            addresstype: 'suburb',
            address: {
              suburb: 'Kalyanpur',
              city: 'Kanpur',
              state_district: 'Kanpur Nagar',
              state: 'Uttar Pradesh'
            }
          }
        ]
      })
    );

    const res = await geocodeIndiaLocation({ query: 'Kalyanpur, Kanpur' });
    expect(res.ok).toBe(true);
    expect(res.provider).toContain('OpenStreetMap Nominatim');
    expect(res.results[0].name).toContain('Kalyanpur');
    expect(res.results[0].district).toBe('Kanpur Nagar');
    expect(res.results[0].state).toBe('Uttar Pradesh');
  });

  it('falls back to Open-Meteo Geocoding and local directory when providers fail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url) => {
        if (String(url).includes('nominatim')) return { ok: false, status: 429 };
        return {
          ok: true,
          json: async () => ({
            results: [
              {
                id: 55,
                name: 'Ayodhya',
                admin1: 'Uttar Pradesh',
                admin2: 'Ayodhya',
                latitude: 26.7922,
                longitude: 82.1998
              }
            ]
          })
        };
      })
    );

    const omRes = await geocodeIndiaLocation({ query: 'Ayodhya' });
    expect(omRes.provider).toContain('Open-Meteo Geocoding');
    expect(omRes.results[0].name).toBe('Ayodhya');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    const localFallback = await geocodeIndiaLocation({ query: 'Kannauj' });
    expect(localFallback.results.length).toBeGreaterThan(0);
    expect(localFallback.results[0].name).toBe('Kannauj');
    expect(localFallback.results[0].nameHi).toBe('कन्नौज');

    const ruralKhudlapur = await geocodeIndiaLocation({ query: 'Khudlapur' });
    expect(ruralKhudlapur.results[0].name).toBe('Khudlapur');
    expect(ruralKhudlapur.results[0].district).toBe('Kannauj');

    const ruralJalalabad = await geocodeIndiaLocation({ query: 'Jalalabad' });
    expect(ruralJalalabad.results.some((r) => r.district === 'Kannauj')).toBe(true);

    const agraRes = await geocodeIndiaLocation({ query: 'Agra' });
    expect(agraRes.results[0].name).toBe('Agra');

    const invalid = await geocodeIndiaLocation({ query: 'x' });
    expect(invalid.results).toEqual([]);
  });

  it('handles reverse geocoding and /api/winter/locations & /reverse endpoints', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const rev = await reverseGeocodeCoords(26.4499, 80.3319);
    expect(rev.ok).toBe(true);
    expect(rev.location.lat).toBeCloseTo(26.4499, 3);

    const locRes = createMockRes();
    await handleWinterApi(
      { url: '/api/winter/locations?q=Varanasi&state=Uttar+Pradesh', method: 'GET' },
      locRes,
      { ip: '127.0.0.40' }
    );
    expect(locRes.out.status).toBe(200);

    const badRev = createMockRes();
    await handleWinterApi({ url: '/api/winter/reverse?lat=999&lon=80', method: 'GET' }, badRev, {
      ip: '127.0.0.41'
    });
    expect(badRev.out.status).toBe(400);

    const goodRev = createMockRes();
    await handleWinterApi(
      { url: '/api/winter/reverse?lat=26.45&lon=80.33', method: 'GET' },
      goodRev,
      {
        ip: '127.0.0.42'
      }
    );
    expect(goodRev.out.status).toBe(200);
  });

  it('handles client search & reverse geocode errors gracefully', async () => {
    const shortRes = await searchAllIndiaLocations('a');
    expect(shortRes.results).toEqual([]);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    const errSearch = await searchAllIndiaLocations('Kanpur');
    expect(errSearch.ok).toBe(false);

    const errRev = await reverseGeocodeIndia(26.45, 80.33);
    expect(errRev.ok).toBe(false);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
    const netSearch = await searchAllIndiaLocations('Lucknow');
    expect(netSearch.ok).toBe(false);
    const netRev = await reverseGeocodeIndia(26.84, 80.94);
    expect(netRev.ok).toBe(false);
  });
});
