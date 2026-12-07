import { BIGHA_M2_STANDARD, DUPLICATE_RADIUS_M, FAILURE_LEVEL_MSL, PWD_MSL_OFFSET_M, SW26_MAX_MSL } from './constants';
import { distanceM, LatLon } from './geo';

// ---------- Datum ----------
export const pwdToMsl = (pwd: number) => round3(pwd - PWD_MSL_OFFSET_M);
export const mslToPwd = (msl: number) => round3(msl + PWD_MSL_OFFSET_M);
export function toMsl(value: number, datum: 'MSL' | 'PWD'): number {
  return datum === 'PWD' ? pwdToMsl(value) : value;
}
function round3(v: number) {
  return Math.round(v * 1000) / 1000;
}

// ---------- Bigha ----------
/** Area in m² from bigha, using the local bigha size (default 1 bigha = 1,338 m²). */
export function bighaToM2(bigha: number, bighaSizeM2: number = BIGHA_M2_STANDARD): number {
  return bigha * bighaSizeM2;
}

// ---------- Freeboard ----------
/** Freeboard (m) = crest elevation − water level, both m MSL. Negative = overtopped. */
export function freeboard(crestMsl: number, waterMsl: number): number {
  return round3(crestMsl - waterMsl);
}
export function freeboards(crestMsl: number) {
  return { fb_261: freeboard(crestMsl, FAILURE_LEVEL_MSL), fb_286: freeboard(crestMsl, SW26_MAX_MSL) };
}

// ---------- Levelling (height-of-instrument method) ----------
export interface LevelRow {
  code: string;
  bs?: number | null;
  is?: number | null;
  fs?: number | null;
  offset?: number | null;
  remark?: string;
}
export interface LevelResult {
  rows: (LevelRow & { hi: number | null; rl: number | null })[];
  sumBS: number;
  sumFS: number;
  firstRL: number;
  lastRL: number;
  check: number; // (ΣBS − ΣFS) − (last RL − first RL), should be 0
  ok: boolean;
  errors: string[];
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Reduce a levelling table. Row 1 must be a backsight on the benchmark of known RL.
 * A row with both FS and BS is a change point: FS closes the old set-up, BS opens the new one.
 * Arithmetic check: ΣBS − ΣFS = last RL − first RL (intermediate sights are excluded).
 * The "last RL" is the RL of the last foresight (the closing point of the run).
 */
export function reduceLevels(rows: LevelRow[], benchmarkRL: number): LevelResult {
  const errors: string[] = [];
  const out: LevelResult['rows'] = [];
  let hi: number | null = null;
  let sumBS = 0;
  let sumFS = 0;
  let lastFsRL: number | null = null;
  rows.forEach((r, i) => {
    let rl: number | null = null;
    const nSights = [r.bs, r.is, r.fs].filter(isNum).length;
    if (nSights === 0) errors.push(`Row ${i + 1}: no reading`);
    if (isNum(r.is) && (isNum(r.bs) || isNum(r.fs))) errors.push(`Row ${i + 1}: IS cannot be combined with BS or FS`);
    if (i === 0) {
      if (!isNum(r.bs)) errors.push('Row 1 must be a backsight (BS) on the benchmark');
      rl = benchmarkRL;
    }
    if (i > 0 && isNum(r.fs)) {
      if (hi == null) errors.push(`Row ${i + 1}: no instrument height`);
      else {
        rl = hi - r.fs;
        sumFS += r.fs;
        lastFsRL = rl;
      }
    } else if (i > 0 && isNum(r.is)) {
      if (hi == null) errors.push(`Row ${i + 1}: no instrument height`);
      else rl = hi - r.is;
    }
    if (isNum(r.bs)) {
      if (rl == null) errors.push(`Row ${i + 1}: backsight on a point of unknown level`);
      else {
        hi = rl + r.bs;
        sumBS += r.bs;
      }
    }
    out.push({ ...r, hi: isNum(r.bs) && rl != null ? r4(rl + r.bs) : null, rl: rl == null ? null : r4(rl) });
  });
  const lastRL = lastFsRL ?? benchmarkRL;
  const check = r4(sumBS - sumFS - (lastRL - benchmarkRL));
  if (lastFsRL == null && rows.length > 1) errors.push('The run must end with a foresight (FS)');
  return { rows: out, sumBS: r4(sumBS), sumFS: r4(sumFS), firstRL: benchmarkRL, lastRL: r4(lastRL), check, ok: errors.length === 0 && Math.abs(check) < 0.0005, errors };
}
function r4(v: number) {
  return Math.round(v * 10000) / 10000 + 0; // + 0 turns -0 into 0
}

// ---------- Cross-section geometry ----------
export const POINT_CODES = [
  'RS_TOE',
  'RS_SLOPE',
  'RS_CREST_EDGE',
  'CREST_CL',
  'LS_CREST_EDGE',
  'LS_SLOPE',
  'LS_TOE',
  'GROUND_LS',
  'BM',
  'CP',
  'OTHER',
] as const;
export type PointCode = (typeof POINT_CODES)[number];

export interface SectionPoint {
  code: string;
  offset: number | null; // horizontal distance along the section (m)
  z: number | null; // elevation m MSL
}

export interface CrestMetrics {
  crest_elev_msl: number | null;
  crest_elev_pwd: number | null;
  crest_width_m: number | null;
  rs_slope_1_in: number | null;
  ls_slope_1_in: number | null;
  height_above_land_m: number | null;
  fb_261_m: number | null;
  fb_286_m: number | null;
  notes: string[];
}

const first = (pts: SectionPoint[], code: string) => pts.find((p) => p.code === code && p.z != null);

/**
 * Crest elevation  = elevation of CREST_CL; if absent, the higher of the two crest edges.
 * Crest width      = |offset(LS_CREST_EDGE) − offset(RS_CREST_EDGE)|.
 * Slope 1:x        = horizontal distance toe→crest edge / height difference toe→crest edge.
 * Height above land = crest elevation − GROUND_LS (or LS_TOE if GROUND_LS is missing).
 */
export function crestMetrics(pts: SectionPoint[]): CrestMetrics {
  const notes: string[] = [];
  const cl = first(pts, 'CREST_CL');
  const rse = first(pts, 'RS_CREST_EDGE');
  const lse = first(pts, 'LS_CREST_EDGE');
  const rst = first(pts, 'RS_TOE');
  const lst = first(pts, 'LS_TOE');
  const gnd = first(pts, 'GROUND_LS') ?? lst;

  let crest: number | null = cl?.z ?? null;
  if (crest == null) {
    const edges = [rse?.z, lse?.z].filter((z): z is number => z != null);
    if (edges.length) {
      crest = Math.max(...edges);
      notes.push('crest from edge (no CREST_CL)');
    }
  }
  const width = rse?.offset != null && lse?.offset != null ? Math.abs(lse.offset - rse.offset) : null;
  const slope = (toe?: SectionPoint, edge?: SectionPoint) => {
    if (!toe || !edge || toe.offset == null || edge.offset == null || toe.z == null || edge.z == null) return null;
    const dz = edge.z - toe.z;
    if (dz <= 0) return null;
    return Math.abs(edge.offset - toe.offset) / dz;
  };
  const height = crest != null && gnd?.z != null ? crest - gnd.z : null;
  if (gnd && gnd.code === 'LS_TOE') notes.push('height above land from LS_TOE (no GROUND_LS)');
  const r = (v: number | null, d = 3) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
  return {
    crest_elev_msl: r(crest),
    crest_elev_pwd: crest == null ? null : mslToPwd(crest),
    crest_width_m: r(width, 2),
    rs_slope_1_in: r(slope(rst, rse), 2),
    ls_slope_1_in: r(slope(lst, lse), 2),
    height_above_land_m: r(height),
    fb_261_m: crest == null ? null : freeboard(crest, FAILURE_LEVEL_MSL),
    fb_286_m: crest == null ? null : freeboard(crest, SW26_MAX_MSL),
    notes,
  };
}

/** Offsets for RTK points: distance along the line from the first to the last point (m). */
export function projectOffsets(pts: { e: number; n: number }[]): number[] {
  if (pts.length < 2) return pts.map(() => 0);
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.e - a.e;
  const dy = b.n - a.n;
  const L = Math.hypot(dx, dy) || 1;
  return pts.map((p) => ((p.e - a.e) * dx + (p.n - a.n) * dy) / L);
}

// ---------- Duplicates ----------
export interface DupCandidate {
  record_id: string;
  form: string;
  local_date: string;
  lat: number | null;
  lon: number | null;
  void?: boolean;
}
export function findDuplicates(rec: DupCandidate, others: DupCandidate[], radiusM = DUPLICATE_RADIUS_M): DupCandidate[] {
  if (rec.lat == null || rec.lon == null) return [];
  const p: LatLon = { lat: rec.lat, lon: rec.lon };
  return others.filter(
    (o) =>
      o.record_id !== rec.record_id &&
      !o.void &&
      o.form === rec.form &&
      o.local_date === rec.local_date &&
      o.lat != null &&
      o.lon != null &&
      distanceM(p, { lat: o.lat, lon: o.lon }) <= radiusM,
  );
}
