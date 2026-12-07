import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useT } from '../i18n';
import { useGeoWatch, useSettings, useWakeLock } from '../hooks';
import { POINT_CODES, reduceLevels, LevelRow } from '../lib/calc';
import { sectionPoints, LevelsData, RtkRow } from '../lib/section';
import { round } from '../lib/geo';
import { utcIso } from '../lib/time';
import { FAILURE_LEVEL_MSL, SW26_MAX_MSL, DESIGN_CREST_MSL } from '../lib/constants';
import { NumberInput } from './inputs';
import type { Data } from '../types';
import type { Refs } from '../refs';

const CODE_LABEL: Record<string, string> = {
  RS_TOE: 'River-side toe',
  RS_SLOPE: 'River-side slope',
  RS_CREST_EDGE: 'River-side crest edge',
  CREST_CL: 'Crest centre',
  LS_CREST_EDGE: 'Land-side crest edge',
  LS_SLOPE: 'Land-side slope',
  LS_TOE: 'Land-side toe',
  GROUND_LS: 'Ground / gher behind',
  BM: 'Benchmark',
  CP: 'Change point',
  OTHER: 'Other',
};

function CodeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {POINT_CODES.map((c) => (
        <option key={c} value={c}>
          {c} – {CODE_LABEL[c]}
        </option>
      ))}
    </select>
  );
}

// ---------------- Levelling table ----------------
const DEFAULT_LEVEL_ROWS: LevelRow[] = [
  { code: 'BM', bs: null },
  { code: 'RS_TOE', is: null, offset: 0 },
  { code: 'RS_SLOPE', is: null, offset: null },
  { code: 'RS_CREST_EDGE', is: null, offset: null },
  { code: 'CREST_CL', is: null, offset: null },
  { code: 'LS_CREST_EDGE', is: null, offset: null },
  { code: 'LS_SLOPE', is: null, offset: null },
  { code: 'LS_TOE', is: null, offset: null },
  { code: 'GROUND_LS', fs: null, offset: null },
];

export function LevelTable({ value, onChange }: { value: LevelsData | undefined; onChange: (v: LevelsData) => void }) {
  const { t } = useT();
  const bms = useLiveQuery(() => db.records.where('form').equals('BM').filter((r) => !r.void && r.status === 'saved').toArray(), []) ?? [];
  const v: LevelsData = value ?? { bm_id: '', bm_rl: null, bm_datum: 'MSL', rows: DEFAULT_LEVEL_ROWS };
  const set = (p: Partial<LevelsData>) => onChange({ ...v, ...p });
  const setRow = (i: number, p: Partial<LevelRow>) => set({ rows: v.rows.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const res = v.bm_rl != null ? reduceLevels(v.rows, v.bm_rl) : null;
  return (
    <div className="widget">
      <div className="grid2">
        <label className="field">
          <span className="lbl">Benchmark</span>
          <select
            value={v.bm_id ?? ''}
            onChange={(e) => {
              const bm = bms.find((b) => b.data.bm_id === e.target.value);
              set(bm ? { bm_id: bm.data.bm_id, bm_rl: bm.data.elev, bm_datum: bm.data.datum } : { bm_id: e.target.value });
            }}
          >
            <option value="">— manual —</option>
            {bms.map((b) => (
              <option key={b.record_id} value={b.data.bm_id}>
                {b.data.bm_id} ({b.data.elev} m {b.data.datum})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="lbl">
            BM RL <span className="unit">m</span>
          </span>
          <div className="row nowrap">
            <NumberInput value={v.bm_rl} onChange={(x) => set({ bm_rl: x })} />
            <select value={v.bm_datum} onChange={(e) => set({ bm_datum: e.target.value as any })}>
              <option value="MSL">MSL</option>
              <option value="PWD">PWD</option>
            </select>
          </div>
        </label>
      </div>
      <div className="table-scroll">
        <table className="grid-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Code</th>
              <th>BS (m)</th>
              <th>IS (m)</th>
              <th>FS (m)</th>
              <th>Offset (m)</th>
              <th>HI</th>
              <th>RL ({v.bm_datum})</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {v.rows.map((r, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <CodeSelect value={r.code} onChange={(c) => setRow(i, { code: c })} />
                </td>
                <td>
                  <NumberInput className="cell" value={r.bs} onChange={(x) => setRow(i, { bs: x })} />
                </td>
                <td>
                  <NumberInput className="cell" value={r.is} onChange={(x) => setRow(i, { is: x })} />
                </td>
                <td>
                  <NumberInput className="cell" value={r.fs} onChange={(x) => setRow(i, { fs: x })} />
                </td>
                <td>
                  <NumberInput className="cell" value={r.offset} onChange={(x) => setRow(i, { offset: x })} />
                </td>
                <td className="mono">{res?.rows[i]?.hi?.toFixed(3) ?? ''}</td>
                <td className="mono">{res?.rows[i]?.rl?.toFixed(3) ?? ''}</td>
                <td>
                  <button className="btn tiny" onClick={() => set({ rows: v.rows.filter((_, j) => j !== i) })}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="btn" onClick={() => set({ rows: [...v.rows, { code: 'OTHER', is: null, offset: null }] })}>
          + {t('add_row')}
        </button>
      </div>
      <p className="hint">Row 1 = backsight on the benchmark. Change point: enter FS and BS on the same row. Offset = horizontal distance along the section (tape), same zero for all points.</p>
      {res && (
        <div className={`check ${res.ok ? 'ok' : 'bad'}`}>
          ΣBS {res.sumBS.toFixed(3)} − ΣFS {res.sumFS.toFixed(3)} = {(res.sumBS - res.sumFS).toFixed(3)} · last RL − first RL = {(res.lastRL - res.firstRL).toFixed(3)} · {res.ok ? '✔ check OK' : `✖ ${res.errors.join('; ') || `misclosure ${res.check}`}`}
        </div>
      )}
    </div>
  );
}

// ---------------- RTK table ----------------
export function RtkTable({ value, onChange }: { value: RtkRow[] | undefined; onChange: (v: RtkRow[]) => void }) {
  const { t } = useT();
  const rows = value ?? [];
  const setRow = (i: number, p: Partial<RtkRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const add = () => onChange([...rows, { code: rows.length ? 'OTHER' : 'RS_TOE', e: null, n: null, z: null, datum: rows[rows.length - 1]?.datum ?? 'MSL', fix: 'fixed', offset: null }]);
  return (
    <div className="widget">
      <div className="table-scroll">
        <table className="grid-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Code</th>
              <th>Easting (m)</th>
              <th>Northing (m)</th>
              <th>Elev. (m)</th>
              <th>Datum</th>
              <th>Fix</th>
              <th>Offset (m, opt.)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <CodeSelect value={r.code} onChange={(c) => setRow(i, { code: c })} />
                </td>
                <td>
                  <NumberInput className="cell wide" value={r.e} onChange={(x) => setRow(i, { e: x })} />
                </td>
                <td>
                  <NumberInput className="cell wide" value={r.n} onChange={(x) => setRow(i, { n: x })} />
                </td>
                <td>
                  <NumberInput className="cell" value={r.z} onChange={(x) => setRow(i, { z: x })} />
                </td>
                <td>
                  <select value={r.datum} onChange={(e) => setRow(i, { datum: e.target.value as any })}>
                    <option>MSL</option>
                    <option>PWD</option>
                  </select>
                </td>
                <td>
                  <select value={r.fix} onChange={(e) => setRow(i, { fix: e.target.value as any })} className={r.fix === 'float' ? 'warn' : ''}>
                    <option value="fixed">fixed</option>
                    <option value="float">float</option>
                    <option value="">?</option>
                  </select>
                </td>
                <td>
                  <NumberInput className="cell" value={r.offset} onChange={(x) => setRow(i, { offset: x })} />
                </td>
                <td>
                  <button className="btn tiny" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn" onClick={add}>
        + {t('add_row')}
      </button>
      <p className="hint">Easting/Northing in UTM 45N (EPSG:32645). If offsets are blank they are computed by projecting each point onto the line from the first to the last point.</p>
    </div>
  );
}

// ---------------- Profile chart (SVG) ----------------
export function ProfileChart({ data }: { data: Data }) {
  const pts = sectionPoints(data).filter((p) => p.offset != null && p.z != null) as { code: string; offset: number; z: number }[];
  if (pts.length < 2) return <div className="hint">Profile appears when two or more points have offset and elevation.</div>;
  const sorted = [...pts].sort((a, b) => a.offset - b.offset);
  const xs = sorted.map((p) => p.offset);
  const zs = [...sorted.map((p) => p.z), FAILURE_LEVEL_MSL, SW26_MAX_MSL, DESIGN_CREST_MSL];
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...zs) - 0.3;
  const z1 = Math.max(...zs) + 0.3;
  const W = 340;
  const H = 200;
  const P = { l: 34, r: 8, t: 8, b: 22 };
  const sx = (x: number) => P.l + ((x - x0) / (x1 - x0 || 1)) * (W - P.l - P.r);
  const sz = (z: number) => H - P.b - ((z - z0) / (z1 - z0 || 1)) * (H - P.t - P.b);
  const line = sorted.map((p, i) => `${i ? 'L' : 'M'}${sx(p.offset).toFixed(1)},${sz(p.z).toFixed(1)}`).join(' ');
  const ref = (z: number, label: string, cls: string) => (
    <g className={cls}>
      <line x1={P.l} x2={W - P.r} y1={sz(z)} y2={sz(z)} />
      <text x={W - P.r - 2} y={sz(z) - 3} textAnchor="end">
        {label}
      </text>
    </g>
  );
  const ticks = 5;
  return (
    <svg className="profile" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cross-section profile">
      {Array.from({ length: ticks + 1 }, (_, i) => z0 + ((z1 - z0) * i) / ticks).map((z) => (
        <g key={z} className="axis">
          <line x1={P.l} x2={W - P.r} y1={sz(z)} y2={sz(z)} />
          <text x={P.l - 3} y={sz(z) + 3} textAnchor="end">
            {z.toFixed(1)}
          </text>
        </g>
      ))}
      {ref(DESIGN_CREST_MSL, `design ${DESIGN_CREST_MSL}`, 'ref design')}
      {ref(SW26_MAX_MSL, `max ${SW26_MAX_MSL}`, 'ref max')}
      {ref(FAILURE_LEVEL_MSL, `31 Mar 2025 ${FAILURE_LEVEL_MSL}`, 'ref fail')}
      <path d={`${line} L${sx(sorted[sorted.length - 1].offset)},${H - P.b} L${sx(sorted[0].offset)},${H - P.b} Z`} className="body" />
      <path d={line} className="surface" />
      {sorted.map((p, i) => (
        <circle key={i} cx={sx(p.offset)} cy={sz(p.z)} r={3} className="pt">
          <title>
            {p.code}: {p.z.toFixed(3)} m MSL @ {p.offset} m
          </title>
        </circle>
      ))}
      <text x={P.l} y={H - 6} className="axis-label">
        offset {x0.toFixed(1)}–{x1.toFixed(1)} m · elevation m MSL
      </text>
    </svg>
  );
}

// ---------------- Track recorder ----------------
export interface TrackPt {
  lat: number;
  lon: number;
  acc: number;
  t: string;
}
export function TrackWidget({ value, onChange }: { value: { points: TrackPt[]; closed: boolean } | undefined; onChange: (v: { points: TrackPt[]; closed: boolean }) => void }) {
  const { t } = useT();
  const v = value ?? { points: [], closed: false };
  const [on, setOn] = useState(false);
  const { fix } = useGeoWatch(on);
  useWakeLock(on);
  const last = useRef(0);
  const vRef = useRef(v);
  vRef.current = v;
  useEffect(() => {
    if (!on || !fix) return;
    if (fix.time - last.current < 5000) return; // one point every 5 s
    last.current = fix.time;
    const cur = vRef.current;
    onChange({ ...cur, points: [...cur.points, { lat: round(fix.lat, 7), lon: round(fix.lon, 7), acc: round(fix.accuracy, 1), t: utcIso(new Date(fix.time)) }] });
  }, [fix, on]);
  return (
    <div className="widget">
      <div className="row">
        {!on ? (
          <button className="btn primary big" disabled={v.closed} onClick={() => setOn(true)}>
            ▶ {t('start_track')}
          </button>
        ) : (
          <button className="btn danger big" onClick={() => setOn(false)}>
            ■ {t('stop_track')}
          </button>
        )}
        <span className="pill">
          {v.points.length} {t('points')}
          {fix && on ? ` · ±${fix.accuracy.toFixed(0)} m` : ''}
        </span>
      </div>
      <div className="row">
        <button className="btn" disabled={on || v.points.length < 3} onClick={() => onChange({ ...v, closed: !v.closed })}>
          {v.closed ? t('open_polygon') : t('close_polygon')}
        </button>
      </div>
      <p className="hint">One point is saved every 5 s while recording. The screen stays on. Keep the app open while walking.</p>
    </div>
  );
}

// ---------------- Point list (breach ends, bund line) ----------------
export function PointsWidget({ value, onChange }: { value: TrackPt[] | undefined; onChange: (v: TrackPt[]) => void }) {
  const { t } = useT();
  const pts = value ?? [];
  const [on, setOn] = useState(false);
  const { fix } = useGeoWatch(on);
  return (
    <div className="widget">
      {!on ? (
        <button className="btn" onClick={() => setOn(true)}>
          📡 GPS on
        </button>
      ) : (
        <div className="row">
          <button
            className="btn primary"
            disabled={!fix}
            onClick={() => fix && onChange([...pts, { lat: round(fix.lat, 7), lon: round(fix.lon, 7), acc: round(fix.accuracy, 1), t: utcIso(new Date(fix.time)) }])}
          >
            + {t('add_point')} {fix ? `(±${fix.accuracy.toFixed(0)} m)` : '…'}
          </button>
          <button className="btn ghost" onClick={() => setOn(false)}>
            GPS off
          </button>
        </div>
      )}
      {pts.length > 0 && (
        <ol className="ptlist">
          {pts.map((p, i) => (
            <li key={i}>
              <span className="mono small">
                {p.lat.toFixed(7)}, {p.lon.toFixed(7)} ±{p.acc} m
              </span>
              <button className="btn tiny" onClick={() => onChange(pts.filter((_, j) => j !== i))}>
                ✕
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ---------------- Inventory picker ----------------
export function InventoryPicker({ refs, value, onPick }: { refs: Refs | null; value: string | undefined; onPick: (id: string | null, lat: number | null, lon: number | null) => void }) {
  const { t } = useT();
  const item = refs?.invItems.find((i) => i.id === value);
  return (
    <div className="widget">
      <select
        value={value ?? ''}
        onChange={(e) => {
          const it = refs?.invItems.find((i) => i.id === e.target.value);
          onPick(it ? it.id : null, it?.lat ?? null, it?.lon ?? null);
        }}
      >
        <option value="">— {t('pick_inventory')} —</option>
        {refs?.invItems.map((i) => (
          <option key={i.id} value={i.id}>
            {i.id} · {i.props['Breach point / village']} · {i.props.Date} {i.lat == null ? '(no coordinates)' : ''}
          </option>
        ))}
      </select>
      {item && (
        <div className="inv-card">
          <b>{item.id}</b> {item.props['Breach point / village']}, {item.props.Union}, {item.props.Upazila} · {item.props.River} · {item.props.Date} ({item.props['Date quality']})
          <br />
          <span className="muted">
            {item.lat != null ? `${item.lat.toFixed(7)}, ${item.lon!.toFixed(7)} — ${item.props['Coordinate quality']}` : 'No coordinates in the inventory'}
            {item.props['Landmark used'] ? ` · landmark: ${item.props['Landmark used']}` : ''}
          </span>
          {item.lat != null && (
            <div>
              <a className="btn tiny" href={`geo:${item.lat},${item.lon}?q=${item.lat},${item.lon}(${item.id})`}>
                Navigate
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- Benchmark picker (session form) ----------------
export function BenchmarkPicker({ value, onPick }: { value: string | undefined; onPick: (p: Data) => void }) {
  const { t } = useT();
  const bms = useLiveQuery(() => db.records.where('form').equals('BM').filter((r) => !r.void && r.status === 'saved').toArray(), []) ?? [];
  return (
    <div className="widget">
      <input list="bm-list" value={value ?? ''} placeholder={t('pick_benchmark')} onChange={(e) => {
        const bm = bms.find((b) => b.data.bm_id === e.target.value);
        onPick(bm ? { bm_id: bm.data.bm_id, bm_desc: bm.data.description, bm_elev: bm.data.elev, bm_datum: bm.data.datum } : { bm_id: e.target.value });
      }} />
      <datalist id="bm-list">
        {bms.map((b) => (
          <option key={b.record_id} value={b.data.bm_id}>
            {b.data.elev} m {b.data.datum}
          </option>
        ))}
      </datalist>
    </div>
  );
}

// ---------------- Team picker ----------------
export function TeamPicker({ value, onChange }: { value: string[] | undefined; onChange: (v: string[]) => void }) {
  const { s } = useSettings();
  const arr = value ?? [];
  if (!s.team.length) return <div className="warn">Add the team list in Settings.</div>;
  return (
    <div className="chips">
      {s.team.map((m) => (
        <button key={m} type="button" className={`chip ${arr.includes(m) ? 'on' : ''}`} onClick={() => onChange(arr.includes(m) ? arr.filter((x) => x !== m) : [...arr, m])}>
          {m}
        </button>
      ))}
    </div>
  );
}

// ---------------- Consent ----------------
export function ConsentBlock() {
  const { t } = useT();
  const { s } = useSettings();
  const [en, setEn] = useState(false);
  if (!s.consent_text_bn.trim()) return <div className="warn big">{t('consent_missing')}</div>;
  return (
    <div className="consent">
      <div className="consent-text" lang={en ? 'en' : 'bn'}>
        {en ? s.consent_text_en || '(no English text entered)' : s.consent_text_bn}
      </div>
      <button className="btn tiny" onClick={() => setEn(!en)}>
        {en ? 'বাংলা' : 'English'}
      </button>
    </div>
  );
}
