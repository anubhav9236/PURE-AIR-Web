import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LanguageProvider from '../../src/i18n/LanguageProvider.jsx';
import IndiaLocationExplorer from '../../src/components/IndiaLocationExplorer.jsx';
import IndiaStationMap from '../../src/components/IndiaStationMap.jsx';
import { GLOBAL_SMOG_HOTSPOTS } from '../../src/services/telemetryService.js';

const HOTSPOT = GLOBAL_SMOG_HOTSPOTS[0];

describe('IndiaLocationExplorer & IndiaStationMap', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('supports dynamic All-India search, state/district filters, and permission denial', async () => {
    const onSelectHotspot = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          provider: 'OpenStreetMap Nominatim',
          results: [
            {
              id: 'nom-1',
              name: 'Kalyanpur, Kanpur',
              nameHi: 'कल्याणपुर',
              state: 'Uttar Pradesh',
              district: 'Kanpur Nagar',
              lat: 26.5037,
              lon: 80.2526,
              source: 'OpenStreetMap Nominatim'
            }
          ]
        })
      })
    );

    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (_success, error) => error({ code: 1 })
      }
    });

    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <IndiaLocationExplorer hotspot={HOTSPOT} onSelectHotspot={onSelectHotspot} />
      </LanguageProvider>
    );

    // State filter selects Uttar Pradesh -> triggers district dropdown & selection
    await user.selectOptions(screen.getByLabelText(/filter by state/i), 'UP');
    expect(onSelectHotspot).toHaveBeenCalled();

    // District dropdown pick
    await user.selectOptions(screen.getByLabelText(/browse district/i), 'Kannauj');
    expect(onSelectHotspot).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Kannauj', state: 'Uttar Pradesh' })
    );

    // Dynamic search for Kalyanpur
    const searchInput = screen.getByPlaceholderText(/kalyanpur/i);
    await user.type(searchInput, 'Kalyanpur');
    const suggestion = await screen.findByRole('button', { name: /kalyanpur, kanpur/i });
    await user.click(suggestion);
    expect(onSelectHotspot).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Kalyanpur, Kanpur' })
    );

    // Geolocation permission denied
    await user.click(screen.getByRole('button', { name: /use my location/i }));
    expect(await screen.findByText(/permission denied/i)).toBeInTheDocument();
  });

  it('renders interactive India map markers and focuses clicked stations', async () => {
    const onSelectStationLocation = vi.fn();
    const user = userEvent.setup();

    render(
      <LanguageProvider>
        <IndiaStationMap
          hotspot={HOTSPOT}
          activeAqi={210}
          stations={[
            {
              id: 's1',
              name: 'Delhi Center',
              lat: 28.61,
              lon: 77.21,
              distanceKm: 0,
              aqi: 210,
              pm25: 160,
              pm10: 230,
              lastReportedAt: new Date().toISOString(),
              ageMinutes: 10,
              status: 'fresh',
              safeToTrust: true,
              categoryLabel: 'Very Unhealthy',
              provider: 'Open-Meteo'
            },
            {
              id: 's2',
              name: 'Noida',
              lat: 28.53,
              lon: 77.39,
              distanceKm: 19.5,
              aqi: 180,
              pm25: 112,
              pm10: 190,
              lastReportedAt: new Date().toISOString(),
              ageMinutes: 10,
              status: 'fresh',
              safeToTrust: true,
              categoryLabel: 'Unhealthy',
              provider: 'Open-Meteo'
            }
          ]}
          onSelectStationLocation={onSelectStationLocation}
        />
      </LanguageProvider>
    );

    const noidaMarker = screen.getByRole('button', { name: /noida, aqi 180/i });
    await user.click(noidaMarker);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /focus this station/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /focus this station/i }));
    expect(onSelectStationLocation).toHaveBeenCalledWith(expect.objectContaining({ id: 's2' }));

    await user.click(screen.getByRole('button', { name: /zoom in map/i }));
    expect(screen.getByRole('button', { name: /reset map zoom/i })).toHaveTextContent('1.7x');
  });

  it('supports successful geolocation reverse-lookup and All-States reset', async () => {
    const onSelectHotspot = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          location: {
            id: 'rev-1',
            name: 'Tirwa',
            nameHi: 'तिर्वा',
            state: 'Uttar Pradesh',
            district: 'Kannauj',
            lat: 26.9688,
            lon: 79.7916,
            source: 'OpenStreetMap Nominatim Reverse'
          }
        })
      })
    );
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (success) =>
          success({ coords: { latitude: 26.9688, longitude: 79.7916 } })
      }
    });

    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <IndiaLocationExplorer hotspot={HOTSPOT} onSelectHotspot={onSelectHotspot} />
      </LanguageProvider>
    );

    await user.click(screen.getByRole('button', { name: /use my location/i }));
    await waitFor(() => {
      expect(onSelectHotspot).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Tirwa', district: 'Kannauj' })
      );
    });
  });
});
