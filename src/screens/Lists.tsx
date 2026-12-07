import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { FORMS, FORM_BY_CODE } from '../forms';
import { bnNum, useT } from '../i18n';
import { navigate, useSettings } from '../hooks';
import { DESIGN_CREST_MSL, FAILURE_LEVEL_MSL, SW26_MAX_MSL } from '../lib/constants';
import type { Rec } from '../types';

export function RecordList() {
  const { t, tl } = useT();
  const { s } = useSettings();
  const all = useLiveQuery(() => db.records.toArray(), []) ?? [];
  const [form, setForm] = useState('');
  const [date, setDate] = useState('');
  const [surveyor, setSurveyor] = useState('');
  const [flag, setFlag] = useState('');
  const [showVoid, setShowVoid] = useState(false);
  const surveyors = useMemo(() => [...new Set(all.map((r) => r.surveyor))].filter(Boolean), [all]);
  const list = all
    .filter((r) => r.demo === s.demo_mode)
    .filter((r) => (!form || r.form === form) && (!date || r.local_date === date) && (!surveyor || r.surveyor === surveyor) && (!flag || r.quality_flag === flag) && (showVoid || !r.void))
    .sort((a, b) => b.created_utc.localeCompare(a.created_utc));
  return (
    <div className="page">
      <div className="filters">
        <select value={form} onChange={(e) => setForm(e.target.value)}>
          <option value="">{t('form')}: {t('filter_all')}</option>
          {FORMS.map((f) => (
            <option key={f.code} value={f.code}>
              {f.icon} {tl(f.short)}
            </option>
          ))}
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <select value={surveyor} onChange={(e) => setSurveyor(e.target.value)}>
          <option value="">{t('surveyor')}: {t('filter_all')}</option>
          {surveyors.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select value={flag} onChange={(e) => setFlag(e.target.value)}>
          <option value="">{t('quality')}: {t('filter_all')}</option>
          <option value="good">{t('good')}</option>
          <option value="check">{t('check')}</option>
          <option value="doubtful">{t('doubtful')}</option>
        </select>
        <label className="inline">
          <input type="checkbox" checked={showVoid} onChange={(e) => setShowVoid(e.target.checked)} /> {t('voided')}
        </label>
      </div>
      <div className="muted small">{list.length}</div>
      {list.length === 0 && <div className="muted">{t('no_records')}</div>}
      {list.map((r) => (
        <button key={r.record_id} className={`list-item rec ${r.void ? 'is-void' : ''}`} style={{ borderLeftColor: FORM_BY_CODE[r.form].color }} onClick={() => navigate(`/rec/${r.record_id}`)}>
          <div>
            {FORM_BY_CODE[r.form].icon} <span className="mono">{r.record_id}</span>
          </div>
          <div className="small muted">
            {r.created_local.slice(0, 16).replace('T', ' ')} · {r.surveyor} · <span className={`flag ${r.quality_flag}`}>{t(r.quality_flag)}</span> ·{' '}
            {r.void ? t('voided') : r.status === 'saved' ? t('saved') : t('draft')}
            {summaryLine(r)}
          </div>
        </button>
      ))}
    </div>
  );
}

function summaryLine(r: Rec) {
  const d = r.data;
  switch (r.form) {
    case 'CREST':
      return d.crest_elev_msl != null ? ` · crest ${d.crest_elev_msl} m MSL` : '';
    case 'BM':
      return d.bm_id ? ` · ${d.bm_id}` : '';
    case 'INV':
      return d.inventory_id ? ` · ${d.inventory_id} ${d.location_quality ?? ''}` : '';
    case 'DEPTH':
      return d.mark_height_m != null ? ` · ${d.mark_height_m} m` : '';
    case 'WL':
      return d.wl_msl != null ? ` · ${d.wl_msl} m MSL` : '';
    case 'INT':
      return ` · ${d.respondent_code ?? ''} consent ${d.consent_given ?? '?'}`;
    default:
      return '';
  }
}

const stat = (xs: number[]) => (xs.length ? { n: xs.length, mean: xs.reduce((a, b) => a + b, 0) / xs.length, min: Math.min(...xs), max: Math.max(...xs) } : null);

export function Summary() {
  const { t, tl, lang } = useT();
  const { s } = useSettings();
  const recs = useLiveQuery(() => db.records.filter((r) => !r.void && r.status === 'saved' && r.demo === s.demo_mode).toArray(), [s.demo_mode]) ?? [];
  const by = (c: string) => recs.filter((r) => r.form === c);
  const crest = stat(by('CREST').map((r) => r.data.crest_elev_msl).filter((x): x is number => typeof x === 'number'));
  const crestRecs = by('CREST').filter((r) => typeof r.data.crest_elev_msl === 'number');
  const below = crestRecs.filter((r) => r.data.crest_elev_msl < DESIGN_CREST_MSL).length;
  const below261 = crestRecs.filter((r) => r.data.crest_elev_msl < FAILURE_LEVEL_MSL).length;
  const below286 = crestRecs.filter((r) => r.data.crest_elev_msl < SW26_MAX_MSL).length;
  const tracks = by('FLOOD').filter((r) => r.data.kind === 'TRACK');
  const len = tracks.reduce((a, r) => a + (r.data.track_length_m ?? 0), 0);
  const polys = tracks.filter((r) => r.data.area_km2 != null);
  const ints = by('INT');
  const inv = by('INV');
  const invIds = new Set(inv.map((r) => r.data.inventory_id));
  const q = (code: string) => new Set(inv.filter((r) => r.data.location_quality === code).map((r) => r.data.inventory_id)).size;
  const f2 = (x: number) => bnNum(x.toFixed(2), lang);

  return (
    <div className="page">
      {s.demo_mode && <div className="pill demo">DEMO</div>}
      <div className="card">
        <div className="card-title">⛰️ {tl(FORM_BY_CODE.CREST.short)}</div>
        <div className="kv2">
          <span>Cross-sections with crest level</span>
          <b>{bnNum(crestRecs.length, lang)}</b>
          <span>Mean crest</span>
          <b>{crest ? `${f2(crest.mean)} m MSL` : '—'}</b>
          <span>Min / max</span>
          <b>{crest ? `${f2(crest.min)} / ${f2(crest.max)} m MSL` : '—'}</b>
          <span>Mean − design ({DESIGN_CREST_MSL})</span>
          <b className={crest && crest.mean < DESIGN_CREST_MSL ? 'neg' : ''}>{crest ? `${f2(crest.mean - DESIGN_CREST_MSL)} m` : '—'}</b>
          <span>Below design {DESIGN_CREST_MSL} m MSL</span>
          <b>{bnNum(below, lang)}</b>
          <span>Below {SW26_MAX_MSL} m MSL (SW26 max)</span>
          <b>{bnNum(below286, lang)}</b>
          <span>Below {FAILURE_LEVEL_MSL} m MSL (31 Mar 2025)</span>
          <b>{bnNum(below261, lang)}</b>
        </div>
        {crestRecs.length > 0 && <CrestBars recs={crestRecs} />}
      </div>
      <div className="card">
        <div className="card-title">🌊 {tl(FORM_BY_CODE.FLOOD.short)}</div>
        <div className="kv2">
          <span>Tracks</span>
          <b>{bnNum(tracks.length, lang)}</b>
          <span>Total boundary length</span>
          <b>{bnNum((len / 1000).toFixed(3), lang)} km</b>
          <span>Closed polygons</span>
          <b>{bnNum(polys.length, lang)}</b>
          <span>Polygon area (sum)</span>
          <b>{bnNum(polys.reduce((a, r) => a + r.data.area_km2, 0).toFixed(4), lang)} km²</b>
          <span>Single boundary points</span>
          <b>{bnNum(by('FLOOD').length - tracks.length, lang)}</b>
        </div>
      </div>
      <div className="card">
        <div className="card-title">🗣️ {tl(FORM_BY_CODE.INT.short)}</div>
        <div className="kv2">
          <span>Interviews</span>
          <b>{bnNum(ints.length, lang)}</b>
          <span>Consent given / refused</span>
          <b>
            {bnNum(ints.filter((r) => r.data.consent_given === 'yes').length, lang)} / {bnNum(ints.filter((r) => r.data.consent_given === 'no').length, lang)}
          </b>
        </div>
      </div>
      <div className="card">
        <div className="card-title">✅ {tl(FORM_BY_CODE.INV.short)}</div>
        <div className="kv2">
          <span>Inventory sites visited</span>
          <b>{bnNum(invIds.size, lang)} / 45</b>
          <span>Surveyed on site</span>
          <b>{bnNum(q('SURVEYED'), lang)}</b>
          <span>Confirmed by locals</span>
          <b>{bnNum(q('LOCAL_CONFIRMED'), lang)}</b>
          <span>Not found</span>
          <b>{bnNum(q('NOT_FOUND'), lang)}</b>
        </div>
      </div>
      <div className="card">
        <div className="card-title">{t('records')}</div>
        <div className="counts">
          {FORMS.map((f) => (
            <div key={f.code} className="count" style={{ borderColor: f.color }}>
              <span>
                {f.icon} {tl(f.short)}
              </span>
              <b>{bnNum(by(f.code).length, lang)}</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CrestBars({ recs }: { recs: Rec[] }) {
  const sorted = [...recs].sort((a, b) => (a.ref?.dist_bichhat_m ?? 0) - (b.ref?.dist_bichhat_m ?? 0));
  const zs = [...sorted.map((r) => r.data.crest_elev_msl as number), DESIGN_CREST_MSL, FAILURE_LEVEL_MSL];
  const z0 = Math.min(...zs) - 0.3;
  const z1 = Math.max(...zs) + 0.2;
  const W = 340;
  const H = 160;
  const bw = Math.max(4, Math.min(30, (W - 40) / sorted.length - 2));
  const sy = (z: number) => H - 18 - ((z - z0) / (z1 - z0)) * (H - 28);
  return (
    <svg className="profile" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Crest elevation by cross-section">
      {[DESIGN_CREST_MSL, SW26_MAX_MSL, FAILURE_LEVEL_MSL].map((z, i) => (
        <g key={z} className={`ref ${['design', 'max', 'fail'][i]}`}>
          <line x1={34} x2={W} y1={sy(z)} y2={sy(z)} />
          <text x={W - 2} y={sy(z) - 2} textAnchor="end">
            {z}
          </text>
        </g>
      ))}
      {sorted.map((r, i) => (
        <rect key={r.record_id} x={36 + i * (bw + 2)} y={sy(r.data.crest_elev_msl)} width={bw} height={H - 18 - sy(r.data.crest_elev_msl)} className={r.data.crest_elev_msl < DESIGN_CREST_MSL ? 'bar low' : 'bar'}>
          <title>
            {r.record_id}: {r.data.crest_elev_msl} m MSL, {((r.ref?.dist_bichhat_m ?? 0) / 1000).toFixed(2)} km from Bichhat
          </title>
        </rect>
      ))}
      <text x={36} y={H - 4} className="axis-label">
        sorted by distance from Bichhat breach · m MSL
      </text>
    </svg>
  );
}
