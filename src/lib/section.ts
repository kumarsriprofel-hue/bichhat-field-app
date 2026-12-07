import { crestMetrics, CrestMetrics, LevelRow, projectOffsets, reduceLevels, SectionPoint, toMsl, LevelResult } from './calc';
import type { Data } from '../types';

export interface LevelsData {
  bm_id?: string;
  bm_rl?: number | null;
  bm_datum?: 'MSL' | 'PWD';
  rows: LevelRow[];
}
export interface RtkRow {
  code: string;
  e: number | null;
  n: number | null;
  z: number | null;
  datum: 'MSL' | 'PWD';
  fix: 'fixed' | 'float' | '';
  offset?: number | null;
}

export function levelResult(d: Data): LevelResult | null {
  const lv = d.levels as LevelsData | undefined;
  if (!lv || lv.bm_rl == null || !lv.rows?.length) return null;
  return reduceLevels(lv.rows, lv.bm_rl);
}

/** Section points in m MSL for either method, excluding BM and change points. */
export function sectionPoints(d: Data): SectionPoint[] {
  if (d.method === 'AUTO_LEVEL') {
    const res = levelResult(d);
    if (!res) return [];
    const datum = (d.levels as LevelsData).bm_datum ?? 'MSL';
    return res.rows
      .filter((r) => r.code !== 'BM' && r.code !== 'CP')
      .map((r) => ({ code: r.code, offset: r.offset ?? null, z: r.rl == null ? null : toMsl(r.rl, datum) }));
  }
  if (d.method === 'RTK') {
    const rows = ((d.rtk as RtkRow[]) ?? []).filter((r) => r.code !== 'BM' && r.code !== 'CP');
    const withEN = rows.filter((r) => r.e != null && r.n != null) as (RtkRow & { e: number; n: number })[];
    const proj = projectOffsets(withEN);
    return rows.map((r) => {
      const i = withEN.indexOf(r as any);
      const offset = r.offset != null ? r.offset : i >= 0 ? Math.round(proj[i] * 1000) / 1000 : null;
      return { code: r.code, offset, z: r.z == null ? null : toMsl(r.z, r.datum) };
    });
  }
  return [];
}

export function sectionMetrics(d: Data): CrestMetrics | null {
  const pts = sectionPoints(d);
  if (!pts.length) return null;
  return crestMetrics(pts);
}
