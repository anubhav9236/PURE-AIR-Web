import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handleWinterApi } from '../../server/winterApi.js';
import { getAwsIntegrationStatus } from '../../server/awsClient.js';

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

describe('Winter API & AWS status handler', () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    process.env = { ...envBackup };
  });

  afterEach(() => {
    process.env = envBackup;
    vi.unstubAllGlobals();
  });

  it('reports AWS integration booleans without leaking credentials or ARNs', async () => {
    delete process.env.AWS_API_GATEWAY_URL;
    delete process.env.DYNAMODB_HISTORY_TABLE;
    delete process.env.SNS_TOPIC_ARN;
    delete process.env.S3_REPORTS_BUCKET;

    const status = getAwsIntegrationStatus();
    expect(status.awsConfigured).toBe(false);
    expect(status.mode).toBe('local-only');

    const res = createMockRes();
    const handled = await handleWinterApi({ url: '/api/winter/aws-status', method: 'GET' }, res, {
      ip: '127.0.0.10'
    });
    expect(handled).toBe(true);
    expect(res.out.status).toBe(200);
    expect(JSON.parse(res.out.body).awsConfigured).toBe(false);
  });

  it('rejects invalid coordinates on /api/winter', async () => {
    const res = createMockRes();
    await handleWinterApi({ url: '/api/winter?cityId=delhi&lat=999&lon=77', method: 'GET' }, res, {
      ip: '127.0.0.11'
    });
    expect(res.out.status).toBe(400);
  });

  it('aggregates live Open-Meteo telemetry cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url) => {
        if (String(url).includes('air-quality-api.open-meteo.com')) {
          return {
            ok: true,
            json: async () => ({
              current: {
                pm2_5: 120,
                pm10: 190,
                nitrogen_dioxide: 40,
                us_aqi: 184,
                time: '2026-12-18T12:00'
              },
              hourly: {
                time: ['2026-12-18T12:00', '2026-12-18T13:00', '2026-12-18T14:00'],
                pm2_5: [120, 95, 85],
                pm10: [190, 150, 140],
                us_aqi: [184, 171, 166]
              }
            })
          };
        }
        return {
          ok: true,
          json: async () => ({
            current: {
              temperature_2m: 15.5,
              relative_humidity_2m: 72,
              weather_code: 45,
              time: '2026-12-18T12:00'
            },
            hourly: {
              time: ['2026-12-18T12:00', '2026-12-18T13:00', '2026-12-18T14:00'],
              temperature_2m: [15.5, 17, 18],
              relative_humidity_2m: [72, 65, 60],
              visibility: [600, 1200, 2500]
            }
          })
        };
      })
    );

    const res = createMockRes();
    await handleWinterApi(
      { url: '/api/winter?cityId=delhi&lat=28.61&lon=77.21', method: 'GET' },
      res,
      { ip: '127.0.0.12' }
    );
    expect(res.out.status).toBe(200);
    const body = JSON.parse(res.out.body);
    expect(body.source).toBe('live');
    expect(body.pm25).toBe(120);
    expect(body.aqiStandard).toBe('Indian CPCB NAQI');
    expect(body.aqi).toBe(300);
    expect(body.usAqi).toBe(184);
    expect(body.reliability).toBe('SATELLITE/MODEL ESTIMATE');
    expect(body.directStationAvailable).toBe(false);
    expect(Array.isArray(body.providerReadings)).toBe(true);
    expect(body.providerReadings.some((r) => r.aqiStandard === 'Indian CPCB NAQI')).toBe(true);
    expect(body.providerReadings.some((r) => r.aqiStandard === 'US EPA AQI')).toBe(true);
    expect(body.visibilityMeters).toBe(600);
    expect(body.stations.length).toBeGreaterThan(0);
  });

  it('honestly marks dynamic locations without CAAQMS stations (e.g. Kannauj) as model estimates with nearest station distance', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url) => {
        if (String(url).includes('air-quality-api.open-meteo.com')) {
          return {
            ok: true,
            json: async () => ({
              current: { pm2_5: 55, pm10: 95, us_aqi: 149, time: '2026-12-18T12:00' },
              hourly: { time: ['2026-12-18T12:00'], pm2_5: [55], pm10: [95], us_aqi: [149] }
            })
          };
        }
        return {
          ok: true,
          json: async () => ({
            current: {
              temperature_2m: 14,
              relative_humidity_2m: 78,
              weather_code: 45,
              time: '2026-12-18T12:00'
            },
            hourly: { time: ['2026-12-18T12:00'], visibility: [1200] }
          })
        };
      })
    );

    const res = createMockRes();
    await handleWinterApi(
      { url: '/api/winter?cityId=up-kannauj&name=Kannauj&lat=27.0552&lon=79.9181', method: 'GET' },
      res,
      { ip: '127.0.0.16' }
    );
    expect(res.out.status).toBe(200);
    const body = JSON.parse(res.out.body);
    expect(body.reliability).toBe('SATELLITE/MODEL ESTIMATE');
    expect(body.directStationAvailable).toBe(false);
    expect(body.nearestStationName).toContain('Kanpur');
    expect(body.nearestStationDistanceKm).toBeGreaterThan(50);
    expect(body.stationCoverageNote).toMatch(/no active cpcb|nearest known cpcb/i);
  });

  it('handles preferences, alerts, and reports cleanly in local mode', async () => {
    const prefsRes = createMockRes();
    await handleWinterApi(
      {
        url: '/api/winter/preferences',
        method: 'POST',
        body: { subscriberId: 'test-user', preferences: { aqiThreshold: 180 } }
      },
      prefsRes,
      { ip: '127.0.0.13' }
    );
    expect(prefsRes.out.status).toBe(200);
    expect(JSON.parse(prefsRes.out.body).mode).toBe('local-only');

    const alertRes = createMockRes();
    await handleWinterApi(
      {
        url: '/api/winter/alerts',
        method: 'POST',
        body: { cityName: 'Delhi NCR', message: 'Test alert' }
      },
      alertRes,
      { ip: '127.0.0.14' }
    );
    expect(alertRes.out.status).toBe(200);
    expect(JSON.parse(alertRes.out.body).dispatched).toBe(false);

    const reportRes = createMockRes();
    await handleWinterApi(
      {
        url: '/api/winter/reports',
        method: 'POST',
        body: { cityId: 'delhi', aqi: 300 }
      },
      reportRes,
      { ip: '127.0.0.15' }
    );
    expect(reportRes.out.status).toBe(200);
    expect(JSON.parse(reportRes.out.body).storedInS3).toBe(false);
  });
});
