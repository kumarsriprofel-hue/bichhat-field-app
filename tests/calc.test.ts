import { describe, expect, it } from 'vitest';
import { bighaToM2, crestMetrics, findDuplicates, freeboard, freeboards, mslToPwd, pwdToMsl, reduceLevels, toMsl, projectOffsets } from '../src/lib/calc';
import { averageFixes, distanceM, polygonAreaKm2, toUtm45, fromUtm45, polylineLengthM } from '../src/lib/geo';
import { dhakaIso, dhakaYmd } from '../src/lib/time';

describe('PWD–MSL conversion', () => {
  it('uses MSL = PWD − 0.46', () => {
    expect(pwdToMsl(4.27)).toBe(3.81);
    expect(mslToPwd(3.81)).toBe(4.27);
    expect(pwdToMsl(0)).toBe(-0.46);
    expect(toMsl(2.0, 'MSL')).toBe(2.0);
    expect(toMsl(2.0, 'PWD')).toBe(1.54);
  });
  it('round-trips', () => {
    for (const v of [-3.2, 0.001, 2.61, 9.99]) expect(pwdToMsl(mslToPwd(v))).toBeCloseTo(v, 3);
  });
});

describe('freeboard', () => {
  it('is crest minus water level', () => {
    expect(freeboard(3.81, 2.61)).toBe(1.2);
    expect(freeboard(2.5, 2.61)).toBe(-0.11);
    expect(freeboards(3.81)).toEqual({ fb_261: 1.2, fb_286: 0.95 });
  });
});

describe('bigha conversion', () => {
  it('defaults to 1 bigha = 1,338 m²', () => {
    expect(bighaToM2(1)).toBe(1338);
    expect(bighaToM2(2.5)).toBe(3345);
  });
  it('uses the local bigha size when given', () => {
    expect(bighaToM2(3, 1600)).toBe(4800);
    expect(bighaToM2(0)).toBe(0);
  });
});

describe('levelling (HI method)', () => {
  // Textbook example: BM RL 2.000; BS 1.500 → HI 3.500; IS 1.000 → 2.500; CP: FS 0.800 BS 1.200 → RL 2.700, HI 3.900; FS 2.100 → 1.800
  const rows = [
    { code: 'BM', bs: 1.5 },
    { code: 'CREST_CL', is: 1.0 },
    { code: 'CP', fs: 0.8, bs: 1.2 },
    { code: 'LS_TOE', fs: 2.1 },
  ];
  it('computes HI and RLs', () => {
    const r = reduceLevels(rows, 2.0);
    expect(r.rows.map((x) => x.rl)).toEqual([2.0, 2.5, 2.7, 1.8]);
    expect(r.rows[0].hi).toBe(3.5);
    expect(r.rows[2].hi).toBe(3.9);
    expect(r.sumBS).toBe(2.7);
    expect(r.sumFS).toBe(2.9);
  });
  it('passes the arithmetic check ΣBS − ΣFS = last RL − first RL', () => {
    const r = reduceLevels(rows, 2.0);
    expect(r.sumBS - r.sumFS).toBeCloseTo(r.lastRL - r.firstRL, 6);
    expect(r.check).toBe(0);
    expect(r.ok).toBe(true);
  });
  it('flags a run that does not start with BS', () => {
    const r = reduceLevels([{ code: 'X', is: 1 }, { code: 'Y', fs: 1 }], 0);
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toMatch(/backsight/);
  });
  it('flags a run without a closing FS', () => {
    const r = reduceLevels([{ code: 'BM', bs: 1 }, { code: 'A', is: 1.2 }], 0);
    expect(r.ok).toBe(false);
  });
  it('flags IS combined with BS', () => {
    const r = reduceLevels([{ code: 'BM', bs: 1 }, { code: 'A', is: 1, bs: 1 }, { code: 'B', fs: 1 }], 0);
    expect(r.ok).toBe(false);
  });
});

describe('crest metrics', () => {
  const pts = [
    { code: 'RS_TOE', offset: 0, z: 0.5 },
    { code: 'RS_CREST_EDGE', offset: 6.6, z: 3.8 }, // 6.6 / 3.3 = 1:2
    { code: 'CREST_CL', offset: 8.6, z: 3.85 },
    { code: 'LS_CREST_EDGE', offset: 10.6, z: 3.8 },
    { code: 'LS_TOE', offset: 15.1, z: 0.8 }, // 4.5 / 3.0 = 1:1.5
    { code: 'GROUND_LS', offset: 20, z: 0.6 },
  ];
  it('computes crest, width, slopes, height and freeboard', () => {
    const m = crestMetrics(pts);
    expect(m.crest_elev_msl).toBe(3.85);
    expect(m.crest_elev_pwd).toBe(4.31);
    expect(m.crest_width_m).toBe(4);
    expect(m.rs_slope_1_in).toBe(2);
    expect(m.ls_slope_1_in).toBe(1.5);
    expect(m.height_above_land_m).toBe(3.25);
    expect(m.fb_261_m).toBe(1.24);
    expect(m.fb_286_m).toBe(0.99);
  });
  it('falls back to the higher crest edge', () => {
    const m = crestMetrics(pts.filter((p) => p.code !== 'CREST_CL'));
    expect(m.crest_elev_msl).toBe(3.8);
    expect(m.notes.length).toBeGreaterThan(0);
  });
  it('projects RTK points onto the section line', () => {
    expect(projectOffsets([{ e: 0, n: 0 }, { e: 3, n: 4 }, { e: 6, n: 8 }])).toEqual([0, 5, 10]);
  });
});

describe('geometry', () => {
  it('UTM 45N round-trip at the Bichhat breach', () => {
    const u = toUtm45(22.4134311, 89.2151655);
    expect(u.e).toBeGreaterThan(700000);
    expect(u.e).toBeLessThan(730000);
    const b = fromUtm45(u.e, u.n);
    expect(b.lat).toBeCloseTo(22.4134311, 7);
    expect(b.lon).toBeCloseTo(89.2151655, 7);
  });
  it('polygon area of a ~1 km square ≈ 1 km²', () => {
    // Build a 1000 m × 1000 m square in UTM and convert back
    const o = toUtm45(22.4, 89.2);
    const sq = [
      [0, 0],
      [1000, 0],
      [1000, 1000],
      [0, 1000],
    ].map(([dx, dy]) => fromUtm45(o.e + dx, o.n + dy));
    expect(polygonAreaKm2(sq)).toBeCloseTo(1.0, 6);
    expect(polygonAreaKm2(sq.slice(0, 2))).toBe(0);
  });
  it('polygon area is independent of vertex order', () => {
    const o = toUtm45(22.4, 89.2);
    const tri = [
      [0, 0],
      [2000, 0],
      [0, 1000],
    ].map(([dx, dy]) => fromUtm45(o.e + dx, o.n + dy));
    expect(polygonAreaKm2(tri)).toBeCloseTo(1.0, 6);
    expect(polygonAreaKm2([...tri].reverse())).toBeCloseTo(1.0, 6);
  });
  it('distance and polyline length', () => {
    const a = { lat: 22.4, lon: 89.2 };
    const b = { lat: 22.401, lon: 89.2 };
    expect(distanceM(a, b)).toBeCloseTo(111.2, 0);
    expect(polylineLengthM([a, b, a])).toBeCloseTo(222.4, 0);
  });
  it('averages fixes', () => {
    const f = (lat: number, acc: number) => ({ lat, lon: 89.2, accuracy: acc, altitude: null, time: 0 });
    const r = averageFixes([f(22.4, 4), f(22.40001, 6), f(22.40002, 5)]);
    expect(r.lat).toBeCloseTo(22.40001, 8);
    expect(r.accuracy).toBe(5);
    expect(r.n).toBe(3);
  });
});

describe('duplicate check', () => {
  const base = { form: 'CREST', local_date: '2026-12-14', lat: 22.4134311, lon: 89.2151655 };
  const others = [
    { record_id: 'A', ...base, lat: 22.4134311 + 3 / 111195 }, // ~3 m north → duplicate
    { record_id: 'B', ...base, lat: 22.4134311 + 8 / 111195 }, // ~8 m → not
    { record_id: 'C', ...base, form: 'DEPTH' }, // other form
    { record_id: 'D', ...base, local_date: '2026-12-15' }, // other day
    { record_id: 'E', ...base, void: true }, // void
    { record_id: 'X', ...base }, // itself
  ];
  it('finds same form, same day, within 5 m', () => {
    const d = findDuplicates({ record_id: 'X', ...base }, others);
    expect(d.map((x) => x.record_id)).toEqual(['A']);
  });
  it('ignores records without GPS', () => {
    expect(findDuplicates({ record_id: 'Y', ...base, lat: null, lon: null }, others)).toEqual([]);
  });
});

describe('time', () => {
  it('formats Dhaka time (UTC+6)', () => {
    const d = new Date('2026-12-13T20:30:00Z');
    expect(dhakaIso(d)).toBe('2026-12-14T02:30:00+06:00');
    expect(dhakaYmd(d)).toBe('20261214');
  });
});
