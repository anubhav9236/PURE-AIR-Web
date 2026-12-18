import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LanguageProvider from '../../src/i18n/LanguageProvider.jsx';
import WinterShield from '../../src/components/WinterShield.jsx';
import { GLOBAL_SMOG_HOTSPOTS } from '../../src/services/telemetryService.js';

const HOTSPOT = GLOBAL_SMOG_HOTSPOTS[0];

describe('WinterShield workspace', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders live telemetry, supports refresh, focus changes, alerts, and report export', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url) => {
        if (String(url).includes('/api/winter/aws-status')) {
          return {
            ok: true,
            json: async () => ({
              awsConfigured: true,
              mode: 'api-gateway-lambda',
              services: { lambda: true, apiGateway: true, dynamodb: true, sns: true, s3: true }
            })
          };
        }
        if (String(url).includes('/api/winter?')) {
          return {
            ok: true,
            json: async () => ({
              cityId: 'delhi',
              cityName: 'Delhi NCR',
              source: 'live',
              provider: 'Open-Meteo CAMS Model (CPCB NAQI)',
              aqiStandard: 'Indian CPCB NAQI',
              mainPollutant: 'PM2.5',
              reliability: 'SATELLITE/MODEL ESTIMATE',
              directStationAvailable: false,
              aqi: 335,
              usAqi: 215,
              pm25: 165,
              pm10: 240,
              no2: 48,
              temp: 11,
              humidity: 88,
              visibilityMeters: 700,
              weatherCode: 45,
              observedAt: nowIso,
              fetchedAt: nowIso,
              hourly: [],
              providerReadings: [
                {
                  provider: 'Open-Meteo CAMS Atmospheric Model (CPCB NAQI)',
                  networkTier: 'satellite-model',
                  reliability: 'SATELLITE/MODEL ESTIMATE',
                  aqi: 335,
                  aqiStandard: 'Indian CPCB NAQI',
                  mainPollutant: 'PM2.5',
                  pm25: 165,
                  pm10: 240,
                  stationName: 'Delhi Grid Cell',
                  distanceKm: 0,
                  observedAt: nowIso,
                  isEstimate: true,
                  methodologyNote: 'Model concentrations converted to CPCB NAQI.'
                },
                {
                  provider: 'Open-Meteo CAMS Atmospheric Model (Raw US EPA Scale)',
                  networkTier: 'satellite-model',
                  reliability: 'SATELLITE/MODEL ESTIMATE',
                  aqi: 215,
                  aqiStandard: 'US EPA AQI',
                  mainPollutant: 'PM2.5 / O3',
                  pm25: 165,
                  pm10: 240,
                  stationName: 'Delhi Grid Cell',
                  distanceKm: 0,
                  observedAt: nowIso,
                  isEstimate: true,
                  methodologyNote: 'Separate US EPA NowCast scale.'
                }
              ],
              stations: [
                {
                  id: 'st-1',
                  name: 'Delhi Center',
                  lat: 28.6139,
                  lon: 77.209,
                  distanceKm: 0,
                  pm25: 165,
                  pm10: 240,
                  lastReportedAt: nowIso,
                  provider: 'Open-Meteo'
                }
              ]
            })
          };
        }
        if (String(url).includes('/api/winter/alerts')) {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              dispatched: true,
              mode: 'api-gateway-lambda',
              message: 'Published to SNS.'
            })
          };
        }
        if (String(url).includes('/api/winter/reports')) {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              storedInS3: true,
              key: 'reports/delhi/snap.json',
              message: 'Archived to S3.'
            })
          };
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            mode: 'api-gateway-lambda',
            message: 'Synced to DynamoDB.'
          })
        };
      })
    );

    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <WinterShield hotspot={HOTSPOT} />
      </LanguageProvider>
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/winter shield/i);
    await waitFor(() => {
      expect(screen.getByText('165 µg/m³')).toBeInTheDocument();
    });
    expect(screen.getByText('0.7 km')).toBeInTheDocument();
    expect(screen.getAllByText('Delhi Center').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('AWS: api-gateway-lambda')).toBeInTheDocument();
    expect(screen.getByText(/Provider & AQI Standard Comparison/i)).toBeInTheDocument();
    expect(screen.getByText('US EPA Scale (Separate)')).toBeInTheDocument();

    // Change household focus
    await user.selectOptions(screen.getByLabelText(/household focus/i), 'children');
    expect(screen.getByText(/school-run vehicle windows closed/i)).toBeInTheDocument();

    // Refresh live feed
    await user.click(screen.getByRole('button', { name: /refresh live feed/i }));
    await waitFor(() => {
      expect(screen.getByText('165 µg/m³')).toBeInTheDocument();
    });

    // Update alert controls and trigger alert
    const aqiInput = screen.getByLabelText(/aqi alert threshold/i);
    await user.clear(aqiInput);
    await user.type(aqiInput, '180');
    await user.click(screen.getByRole('button', { name: /evaluate & send alert/i }));
    expect(await screen.findByText(/Published to SNS/i)).toBeInTheDocument();

    // Archive / Download report
    await user.click(screen.getByRole('button', { name: /archive \/ download report/i }));
    expect(await screen.findByText(/Archived to S3/i)).toBeInTheDocument();

    // Enable browser notifications (jsdom lacks Notification API)
    await user.click(screen.getByRole('button', { name: /enable browser alerts/i }));
    expect(await screen.findByText(/does not support Web Notifications/i)).toBeInTheDocument();
  });

  it('shows honest fallback disclosure when live endpoint is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) })
    );

    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <WinterShield hotspot={HOTSPOT} />
      </LanguageProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/live monitoring feed is currently unreachable/i)
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /save preferences/i }));
    expect(await screen.findByText(/Preferences processed|kept in browser/i)).toBeInTheDocument();
  });

  it('displays Verified AQI data currently unavailable for dynamic locations when live endpoint fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) })
    );

    const dynamicKannauj = {
      ...HOTSPOT,
      id: 'up-kannauj',
      name: 'Kannauj',
      state: 'Uttar Pradesh',
      isDynamicLocation: true,
      aqi: null,
      pm25: null,
      pm10: null,
      no2: null,
      nearestReferenceCity: 'Kanpur',
      nearestReferenceDistanceKm: 78
    };

    render(
      <LanguageProvider>
        <WinterShield hotspot={dynamicKannauj} />
      </LanguageProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Verified AQI data currently unavailable\./i)).toBeInTheDocument();
    });
    expect(screen.getByText('DATA UNAVAILABLE')).toBeInTheDocument();
  });
});
