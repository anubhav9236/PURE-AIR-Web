/**
 * Client-side helpers for All-India dynamic geocoding & reverse geocoding.
 * Calls same-origin `/api/winter/locations` and `/api/winter/reverse`.
 */

/**
 * @typedef {{
 *   id?: string,
 *   name: string,
 *   nameHi?: string,
 *   displayName?: string,
 *   state?: string,
 *   district?: string,
 *   city?: string,
 *   locality?: string,
 *   type?: string,
 *   lat: number,
 *   lon: number,
 *   source?: string
 * }} DynamicLocationResult
 */

/**
 * Search any Indian state, district, city, town, village, or locality.
 *
 * @param {string} query
 * @param {{ state?: string, district?: string, signal?: AbortSignal }} [options]
 * @returns {Promise<{ ok: boolean, results: DynamicLocationResult[], provider?: string, error?: string }>}
 */
export async function searchAllIndiaLocations(query, options = {}) {
  const trimmed = String(query || '').trim();
  if (trimmed.length < 2) {
    return { ok: true, results: [] };
  }

  try {
    const params = new URLSearchParams({ q: trimmed });
    if (options.state) params.set('state', options.state);
    if (options.district) params.set('district', options.district);

    const response = await fetch(`/api/winter/locations?${params.toString()}`, {
      method: 'GET',
      signal: options.signal
    });
    if (!response.ok) {
      return { ok: false, results: [], error: `Location search returned HTTP ${response.status}.` };
    }
    const data = await response.json();
    return {
      ok: Boolean(data?.ok),
      results: Array.isArray(data?.results) ? data.results : [],
      provider: data?.provider,
      error: data?.error
    };
  } catch (error) {
    if (error?.name === 'AbortError') {
      return { ok: false, results: [], error: 'aborted' };
    }
    return { ok: false, results: [], error: 'Location search service unreachable.' };
  }
}

/**
 * Reverse geocode browser geolocation coordinates to an Indian state/district/locality.
 *
 * @param {number} lat
 * @param {number} lon
 * @returns {Promise<{ ok: boolean, location: DynamicLocationResult | null, error?: string }>}
 */
export async function reverseGeocodeIndia(lat, lon) {
  try {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    const response = await fetch(`/api/winter/reverse?${params.toString()}`, { method: 'GET' });
    if (!response.ok) {
      return {
        ok: false,
        location: null,
        error: `Reverse geocoding returned HTTP ${response.status}.`
      };
    }
    const data = await response.json();
    return {
      ok: Boolean(data?.ok && data?.location),
      location: data?.location || null,
      error: data?.error
    };
  } catch {
    return { ok: false, location: null, error: 'Could not resolve current coordinates.' };
  }
}
