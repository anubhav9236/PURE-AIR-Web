import { describe, it, expect } from 'vitest';
import {
  calculateCpcbAqi,
  calculateCpcbSubIndex,
  getCpcbAqiCategory
} from '../../src/services/telemetry/cpcbAqi.js';

describe('Official Indian CPCB NAQI Calculation & Categorization', () => {
  it('computes accurate sub-indices across all 6 CPCB pollutants', () => {
    // PM2.5: 0-30 (0-50), 30-60 (51-100), 60-90 (101-200), 90-120 (201-300), 120-250 (301-400), 250-380 (401-500)
    expect(calculateCpcbSubIndex('pm25', 0)).toBe(0);
    expect(calculateCpcbSubIndex('pm25', 30)).toBe(50);
    expect(calculateCpcbSubIndex('pm25', 60)).toBe(100);
    expect(calculateCpcbSubIndex('pm25', 90)).toBe(200);
    expect(calculateCpcbSubIndex('pm25', 120)).toBe(300);
    expect(calculateCpcbSubIndex('pm25', 250)).toBe(400);
    expect(calculateCpcbSubIndex('pm25', 380)).toBe(500);
    expect(calculateCpcbSubIndex('pm25', 500)).toBe(500);

    // PM10: 50 -> 50, 100 -> 100, 250 -> 200
    expect(calculateCpcbSubIndex('pm10', 50)).toBe(50);
    expect(calculateCpcbSubIndex('pm10', 250)).toBe(200);

    // NO2, O3, CO (mg/m3), SO2
    expect(calculateCpcbSubIndex('no2', 40)).toBe(50);
    expect(calculateCpcbSubIndex('no2', 180)).toBe(200);
    expect(calculateCpcbSubIndex('o3', 100)).toBe(100);
    expect(calculateCpcbSubIndex('co', 2.0)).toBe(100);
    expect(calculateCpcbSubIndex('so2', 80)).toBe(100);

    // Null / invalid handling
    expect(calculateCpcbSubIndex('pm25', null)).toBeNull();
    expect(calculateCpcbSubIndex('pm25', -5)).toBeNull();
    expect(calculateCpcbSubIndex('unknown', 10)).toBeNull();
  });

  it('selects the dominant sub-index as mainPollutant and returns Indian CPCB NAQI', () => {
    const pmDominated = calculateCpcbAqi({
      pm25: 90,
      pm10: 120,
      no2: 40,
      o3: 50,
      so2: 20,
      coUgM3: 1000
    });
    expect(pmDominated.standard).toBe('Indian CPCB NAQI');
    expect(pmDominated.aqi).toBe(200);
    expect(pmDominated.mainPollutant).toBe('PM2.5');
    expect(pmDominated.subIndices.PM10).toBe(114);
    expect(pmDominated.subIndices.CO).toBe(50);

    const o3Dominated = calculateCpcbAqi({ pm25: 20, o3: 168 });
    expect(o3Dominated.aqi).toBe(200);
    expect(o3Dominated.mainPollutant).toBe('O3');

    const coMgResult = calculateCpcbAqi({ coMgM3: 12 });
    expect(coMgResult.mainPollutant).toBe('CO');
    expect(coMgResult.aqi).toBeGreaterThan(200);

    const empty = calculateCpcbAqi({});
    expect(empty.aqi).toBeNull();
    expect(empty.mainPollutant).toBeNull();
  });

  it('maps all 6 official CPCB categories and unavailable state in EN and HI', () => {
    expect(getCpcbAqiCategory(35, 'en').label).toBe('Good');
    expect(getCpcbAqiCategory(75, 'en').label).toBe('Satisfactory');
    expect(getCpcbAqiCategory(155, 'en').label).toBe('Moderate');
    expect(getCpcbAqiCategory(245, 'en').label).toBe('Poor');
    expect(getCpcbAqiCategory(345, 'en').label).toBe('Very Poor');
    expect(getCpcbAqiCategory(455, 'en').label).toBe('Severe');
    expect(getCpcbAqiCategory(null, 'en').label).toBe('Data Unavailable');

    for (const val of [35, 75, 155, 245, 345, 455, null]) {
      expect(getCpcbAqiCategory(val, 'hi').label).toMatch(/[\u0900-\u097F]/);
    }
  });
});
