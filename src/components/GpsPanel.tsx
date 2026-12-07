import { useEffect, useRef, useState } from 'react';
import { useT, bnNum } from '../i18n';
import { useGeoWatch } from '../hooks';
import { averageFixes, Fix, round, toUtm45 } from '../lib/geo';
import { utcIso } from '../lib/time';
import type { GpsData, RefData } from '../types';

export function makeGps(f: { lat: number; lon: number; accuracy: number; altitude: number | null }, time: number, n = 1, spread: number | null = null): GpsData {
  const u = toUtm45(f.lat, f.lon);
  return {
    lat: round(f.lat, 7),
    lon: round(f.lon, 7),
    acc_m: round(f.accuracy, 1),
    alt_m: f.altitude == null ? null : round(f.altitude, 1),
    fix_time_utc: utcIso(new Date(time)),
    avg_n: n,
    spread_m: spread == null ? null : round(spread, 2),
    override_reason: '',
    utm_e: round(u.e, 3),
    utm_n: round(u.n, 3),
  };
}

const AVG_SECONDS = 30;

export function GpsPanel({ gps, refData, threshold, required, onChange }: { gps: GpsData | null; refData: RefData | null; threshold: number; required: boolean; onChange: (g: GpsData | null) => void }) {
  const { t, lang } = useT();
  const [live, setLive] = useState(!gps);
  const { fix, error } = useGeoWatch(live);
  const [avgUntil, setAvgUntil] = useState<number | null>(null);
  const samples = useRef<Fix[]>([]);
  const [, tick] = useState(0);

  // Collect samples while averaging
  useEffect(() => {
    if (avgUntil && fix) samples.current.push(fix);
  }, [fix, avgUntil]);
  useEffect(() => {
    if (!avgUntil) return;
    const id = setInterval(() => {
      tick((x) => x + 1);
      if (Date.now() >= avgUntil) {
        clearInterval(id);
        finishAvg();
      }
    }, 500);
    return () => clearInterval(id);
  }, [avgUntil]);

  function finishAvg() {
    setAvgUntil(null);
    const s = samples.current;
    samples.current = [];
    if (!s.length) return;
    const a = averageFixes(s);
    onChange(makeGps(a, s[s.length - 1].time, a.n, a.spread_m));
    setLive(false);
  }

  const good = (acc: number) => acc <= threshold;
  const remaining = avgUntil ? Math.max(0, Math.ceil((avgUntil - Date.now()) / 1000)) : 0;

  return (
    <div className="card gps">
      <div className="card-title">
        📡 {t('gps')} {required && <span className="req">*</span>}
      </div>
      {live && (
        <div className="gps-live">
          {error === 'denied' ? (
            <div className="warn">{t('gps_denied')}</div>
          ) : !fix ? (
            <div className="muted">{t('gps_waiting')}</div>
          ) : (
            <>
              <div className={`acc-big ${good(fix.accuracy) ? 'ok' : 'bad'}`}>
                ± {bnNum(fix.accuracy.toFixed(1), lang)} m
                <small>
                  {t('gps_live')} · ≤ {threshold} m
                </small>
              </div>
              <div className="mono small">
                {fix.lat.toFixed(7)}, {fix.lon.toFixed(7)}
              </div>
            </>
          )}
          {avgUntil ? (
            <div className="row">
              <div className="pill">
                ⏱ {remaining} s · {samples.current.length} fixes
              </div>
              <button className="btn" onClick={finishAvg}>
                {t('gps_stop')}
              </button>
            </div>
          ) : (
            <div className="row">
              <button className="btn primary" disabled={!fix} onClick={() => fix && (onChange(makeGps(fix, fix.time)), setLive(false))}>
                {t('gps_use')}
              </button>
              <button
                className="btn"
                disabled={!fix}
                onClick={() => {
                  samples.current = fix ? [fix] : [];
                  setAvgUntil(Date.now() + AVG_SECONDS * 1000);
                }}
              >
                {t('gps_avg')}
              </button>
              {gps && (
                <button className="btn ghost" onClick={() => setLive(false)}>
                  {t('cancel')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {gps && !live && (
        <div className="gps-result">
          <div className={`acc-big ${good(gps.acc_m) ? 'ok' : 'bad'}`}>± {bnNum(gps.acc_m.toFixed(1), lang)} m</div>
          <table className="kv">
            <tbody>
              <tr>
                <td>Lat, Lon (WGS 84)</td>
                <td className="mono">
                  {gps.lat.toFixed(7)}, {gps.lon.toFixed(7)}
                </td>
              </tr>
              <tr>
                <td>UTM 45N E, N</td>
                <td className="mono">
                  {gps.utm_e.toFixed(1)}, {gps.utm_n.toFixed(1)}
                </td>
              </tr>
              {gps.avg_n > 1 && (
                <tr>
                  <td>Averaged</td>
                  <td>
                    {gps.avg_n} fixes, spread {gps.spread_m} m
                  </td>
                </tr>
              )}
              <tr>
                <td>Fix time (UTC)</td>
                <td className="mono">{gps.fix_time_utc}</td>
              </tr>
              {gps.alt_m != null && (
                <tr>
                  <td>GPS alt.</td>
                  <td>
                    {gps.alt_m} m <span className="muted">⚠ {t('gps_alt_warn')}</span>
                  </td>
                </tr>
              )}
              {refData && (
                <>
                  <tr>
                    <td>{t('nearest_reach')}</td>
                    <td>
                      {refData.nearest_seg_id} · {refData.nearest_seg_dist_m} m
                    </td>
                  </tr>
                  <tr>
                    <td>{t('nearest_inv')}</td>
                    <td>
                      {refData.nearest_inv_id} · {refData.nearest_inv_dist_m} m
                    </td>
                  </tr>
                  <tr>
                    <td>{t('dist_bichhat')}</td>
                    <td>{(refData.dist_bichhat_m / 1000).toFixed(3)} km</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
          {!good(gps.acc_m) && (
            <label className="field">
              <span className="lbl warn">
                {t('gps_too_poor')} ({threshold} m). {t('gps_override')} <span className="req">*</span>
              </span>
              <input value={gps.override_reason} onChange={(e) => onChange({ ...gps, override_reason: e.target.value })} />
            </label>
          )}
          <div className="row">
            <button className="btn" onClick={() => setLive(true)}>
              🔄 {t('gps_get')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
