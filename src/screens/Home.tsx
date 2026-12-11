import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { commitRecord, createRecord, db, setSetting, storageEstimate } from '../db';
import { FORMS, FORM_BY_CODE } from '../forms';
import { bnNum, useT } from '../i18n';
import { fmtBytes, navigate, useSettings } from '../hooks';
import { dhakaDate, dhakaHm } from '../lib/time';
import { useDialog } from '../components/inputs';
import { runBackup } from '../export/backup';
import type { FormCode } from '../types';
import { HeroBanner } from '../components/HeroBanner';
import { usePending } from '../cloud/CloudCard';
import { cloudEnabled } from '../cloud/client';

export function Home() {
  const { t, tl, lang } = useT();
  const { s, update } = useSettings();
  const today = dhakaDate();
  const recs = useLiveQuery(() => db.records.where('local_date').equals(today).filter((r) => !r.void && r.demo === s.demo_mode).toArray(), [today, s.demo_mode]) ?? [];
  const session = useLiveQuery(() => (s.active_session_id ? db.records.get(s.active_session_id) : undefined), [s.active_session_id]);
  const drafts = useLiveQuery(() => db.records.where('status').equals('draft').filter((r) => !r.void && r.demo === s.demo_mode).toArray(), [s.demo_mode]) ?? [];
  const allSaved = useLiveQuery(() => db.records.where('status').equals('saved').filter((r) => !r.void && r.demo === s.demo_mode).count(), [s.demo_mode]) ?? 0;
  const photoCount = useLiveQuery(() => db.photos.count(), []) ?? 0;
  const pending = usePending();
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const dlg = useDialog();
  useEffect(() => {
    storageEstimate().then(setEst);
  }, [recs.length]);

  const needSetup = !s.device_id || !s.team.length || !s.surveyor;
  const backedUpToday = s.last_backup_utc && dhakaDate(new Date(s.last_backup_utc)) === today;
  const counts = FORMS.map((f) => ({ f, n: recs.filter((r) => r.form === f.code && r.status === 'saved').length })).filter((x) => x.n > 0);

  async function endSession() {
    if (!session) return;
    if (!(await dlg.ask(`${t('end_session')} ${session.record_id}?`))) return;
    if (!session.data.end_time && session.status === 'saved') {
      await commitRecord({ ...session, data: { ...session.data, end_time: dhakaHm() } }, s.surveyor);
    }
    await update({ active_session_id: null });
  }

  async function startSession() {
    const r = await createRecord('SESSION', s, { session_date: today, start_time: dhakaHm(), team_members: s.surveyor ? [s.surveyor] : [] });
    navigate(`/rec/${r.record_id}`);
  }

  return (
    <div className="page home">
      <HeroBanner>
        <div className="hero-greet">{t(greeting())}{s.surveyor ? ',' : ''}</div>
        {s.surveyor && <div className="hero-name">{s.surveyor}</div>}
        <div className="hero-date">📅 {bnNum(today, lang)}</div>
      </HeroBanner>

      <div className="stats">
        <div className="stat s1"><span className="stat-ico">📝</span><b>{bnNum(recs.filter((r) => r.status === 'saved').length, lang)}</b><span>{t('stat_today')}</span></div>
        <div className="stat s2"><span className="stat-ico">🗂</span><b>{bnNum(allSaved, lang)}</b><span>{t('stat_total')}</span></div>
        <div className="stat s3"><span className="stat-ico">📷</span><b>{bnNum(photoCount, lang)}</b><span>{t('stat_photos')}</span></div>
        <div className="stat s4">
          <span className="stat-ico">☁</span>
          <b>{cloudEnabled ? bnNum(pending.records + pending.photos, lang) : '—'}</b>
          <span>{t('stat_pending')}</span>
        </div>
      </div>

      {needSetup && (
        <button className="warn big block" onClick={() => navigate('/settings')}>
          ⚙ {t('setup_needed')}
        </button>
      )}
      <div className="card">
        <div className="card-title">{t('active_session')}</div>
        {session && !session.void ? (
          <>
            <div className="big-line">
              {FORM_BY_CODE.SESSION.icon} {session.data.session_date} · {session.data.start_time}–{session.data.end_time ?? '…'}
            </div>
            <div className="muted">
              {session.record_id} · {(session.data.team_members ?? []).join(', ')}
            </div>
            <div className="row">
              <button className="btn" onClick={() => navigate(`/rec/${session.record_id}`)}>
                ✏️
              </button>
              <button className="btn" onClick={endSession}>
                {t('end_session')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="muted">{t('no_session')}</div>
            <button className="btn primary big" disabled={needSetup} onClick={startSession}>
              📅 {t('start_session')}
            </button>
          </>
        )}
      </div>

      <button className="btn primary huge" disabled={needSetup} onClick={() => navigate('/new')}>
        ＋ {t('new_record')}
      </button>

      {drafts.length > 0 && (
        <div className="card">
          <div className="card-title">{t('draft')}</div>
          {drafts.map((r) => (
            <button key={r.record_id} className="list-item" onClick={() => navigate(`/rec/${r.record_id}`)}>
              {FORM_BY_CODE[r.form].icon} <span className="mono">{r.record_id}</span>
            </button>
          ))}
        </div>
      )}

      <div className="card">
        <div className="card-title">
          {t('today_counts')} ({bnNum(today, lang)})
        </div>
        {counts.length === 0 ? (
          <div className="muted">{t('no_records')}</div>
        ) : (
          <div className="counts">
            {counts.map(({ f, n }) => (
              <div key={f.code} className="count" style={{ borderColor: f.color, '--fc': f.color } as React.CSSProperties}>
                <span>
                  {f.icon} {tl(f.short)}
                </span>
                <b>{bnNum(n, lang)}</b>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="kv2">
          <span>{t('storage_used')}</span>
          <b>{est ? `${fmtBytes(est.usage)} / ${fmtBytes(est.quota)}` : '—'}</b>
          <span>{t('last_backup')}</span>
          <b>{s.last_backup_utc ? new Date(s.last_backup_utc).toLocaleString() : t('never')}</b>
          <span>{t('surveyor')}</span>
          <b>
            {s.surveyor || '—'} · {t('device')} {s.device_id || '—'}
          </b>
        </div>
        {!backedUpToday && (
          <button
            className="warn block"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await runBackup();
                await setSetting('last_backup_utc', new Date().toISOString());
                await update({ last_backup_utc: new Date().toISOString() });
              } finally {
                setBusy(false);
              }
            }}
          >
            💾 {busy ? '…' : t('backup_reminder')}
          </button>
        )}
      </div>
      {dlg.node}
    </div>
  );
}

function greeting(): 'greet_morning' | 'greet_afternoon' | 'greet_evening' {
  const h = Number(dhakaHm().slice(0, 2));
  return h < 12 ? 'greet_morning' : h < 17 ? 'greet_afternoon' : 'greet_evening';
}

export function NewRecord() {
  const { t, tl } = useT();
  const { s, update } = useSettings();
  const session = useLiveQuery(() => (s.active_session_id ? db.records.get(s.active_session_id) : undefined), [s.active_session_id]);
  const hasSession = !!session && !session.void;

  async function start(code: FormCode) {
    const form = FORM_BY_CODE[code];
    const data: Record<string, any> = {};
    for (const f of form.fields) if (f.default !== undefined) data[f.key] = f.default;
    if (code === 'SESSION') Object.assign(data, { session_date: dhakaDate(), start_time: dhakaHm(), team_members: s.surveyor ? [s.surveyor] : [] });
    if (code === 'WL') Object.assign(data, { obs_date: dhakaDate(), obs_time: dhakaHm() });
    if (code === 'INT') {
      const n = s.respondent_counter + 1;
      await update({ respondent_counter: n });
      data.respondent_code = `R-${s.demo_mode ? 'DEMO' : s.device_id}-${String(n).padStart(3, '0')}`;
    }
    const r = await createRecord(code, s, data);
    navigate(`/rec/${r.record_id}`);
  }

  return (
    <div className="page">
      <h2>{t('choose_form')}</h2>
      {!hasSession && <div className="warn">{t('no_session')}</div>}
      <div className="form-grid">
        {FORMS.map((f) => (
          <button key={f.code} className="form-btn" style={{ borderColor: f.color, '--fc': f.color } as React.CSSProperties} disabled={f.code !== 'SESSION' && !hasSession} onClick={() => start(f.code)}>
            <span className="ico">{f.icon}</span>
            <span>{tl(f.title)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
