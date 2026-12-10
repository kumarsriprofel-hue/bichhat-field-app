import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useT } from '../i18n';
import { navigate, useSettings } from '../hooks';
import { useDialog } from '../components/inputs';
import { cloudEnabled } from './client';
import { useAuth } from './auth';
import { pendingCounts, pullAll, PullReport, syncNow, useSyncState } from './sync';

export function usePending() {
  return useLiveQuery(() => (cloudEnabled ? pendingCounts() : Promise.resolve({ records: 0, photos: 0 })), [], { records: 0, photos: 0 });
}

export function CloudCard() {
  const { t } = useT();
  const { s } = useSettings();
  const { profile, offline, signOut } = useAuth();
  const st = useSyncState();
  const pending = usePending();
  const dlg = useDialog();
  const [pull, setPull] = useState<{ busy: string; rep?: PullReport; err?: string }>({ busy: '' });
  // read straight from the database so the time refreshes after each upload
  const lastSync = useLiveQuery(() => db.settings.get('last_sync_utc').then((r) => (r?.value as string | null) ?? s.last_sync_utc), [s.last_sync_utc]);

  if (!cloudEnabled) {
    return (
      <div className="card">
        <div className="card-title">☁ {t('cloud')}</div>
        <p className="hint">{t('cloud_off')}</p>
      </div>
    );
  }
  const waiting = pending.records + pending.photos;
  const deviceMismatch = profile?.device_id && s.device_id && profile.device_id !== s.device_id;

  return (
    <div className="card">
      <div className="card-title">☁ {t('cloud')}</div>
      <div className="small">
        {t('signed_in_as')}: <b>{profile?.full_name || '—'}</b> <span className="mono">{profile?.email}</span> {profile?.role === 'admin' && <span className="pill">admin</span>}
      </div>
      {offline && <div className="muted small">{t('offline_signed_in')}</div>}
      {deviceMismatch && (
        <div className="warn small">
          The project lead assigned device ID <b>{profile!.device_id}</b> to you, but this phone uses <b>{s.device_id}</b>. Keep using {s.device_id} if records were already made with it, and tell the project lead.
        </div>
      )}
      <div className="row">
        <div className="grow">
          {waiting ? (
            <>
              {t('to_upload')}: <b>{pending.records}</b> records, <b>{pending.photos}</b> photos
            </>
          ) : (
            <>✔ {t('all_uploaded')}</>
          )}
          <div className="muted small">
            {t('last_sync')}: {lastSync ? new Date(lastSync).toLocaleString() : t('never')}
            {st.lastResult && ` · ${st.lastResult}`}
          </div>
        </div>
        <button className="btn primary" disabled={st.running || !navigator.onLine} onClick={() => syncNow()}>
          ☁ {st.running ? `${st.step}…` : t('sync_now')}
        </button>
      </div>
      {st.error && <pre className="warn small pre">{st.error}</pre>}
      <p className="hint">
        Saved records and their photos upload automatically when the phone is online. Demo records, drafts, interview audio and the private contact list are never
        uploaded. Keep making backups as well.
      </p>

      {profile?.role === 'admin' && (
        <div className="admin-box">
          <div className="row">
            <button className="btn" onClick={() => navigate('/admin')}>👥 {t('manage_users')}</button>
            <button
              className="btn"
              disabled={!!pull.busy || !navigator.onLine}
              onClick={async () => {
                setPull({ busy: '…' });
                try {
                  const rep = await pullAll((b) => setPull({ busy: b }));
                  setPull({ busy: '', rep });
                } catch (e) {
                  setPull({ busy: '', err: (e as Error).message });
                }
              }}
            >
              ⬇ {pull.busy ? pull.busy : t('pull_all')}
            </button>
          </div>
          <p className="hint">Download merges every surveyor’s records and photos into this device (same rules as importing a backup), so you can build the publication export here.</p>
          {pull.err && <div className="warn">{pull.err}</div>}
          {pull.rep && (
            <div className="report">
              {pull.rep.added} added, {pull.rep.updated} updated, {pull.rep.identical} identical, {pull.rep.photos_added} photos
              {pull.rep.photo_errors > 0 && `, ${pull.rep.photo_errors} photos failed`}
              {pull.rep.conflicts.length > 0 && (
                <div className="warn">
                  {pull.rep.conflicts.length} conflict(s), most recent version kept:
                  <ul>
                    {pull.rep.conflicts.map((c) => (
                      <li key={c.record_id} className="mono small">{c.record_id}: kept {c.kept} · {c.differing_fields.join(', ')}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="row">
        <button
          className="btn ghost"
          onClick={async () => {
            if (waiting && !(await dlg.ask(t('sign_out_unsynced'), t('sign_out')))) return;
            await signOut();
          }}
        >
          {t('sign_out')}
        </button>
      </div>
      {dlg.node}
    </div>
  );
}
