import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { navigate } from '../hooks';
import { supabase } from '../cloud/client';
import { Profile, useAuth } from '../cloud/auth';

interface Row extends Profile {
  n_records?: number;
}

/** Admin only: approve or block surveyors and give each one a device ID. */
export function Admin() {
  const { t } = useT();
  const { profile } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending'>('pending');

  async function load() {
    if (!supabase) return;
    setErr('');
    const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
    if (error) return setErr(error.message);
    const counts = new Map<string, number>();
    const { data: recs } = await supabase.from('records').select('owner');
    for (const r of recs ?? []) counts.set(r.owner, (counts.get(r.owner) ?? 0) + 1);
    const list = (data as Row[]).map((p) => ({ ...p, n_records: counts.get(p.id) ?? 0 }));
    setRows(list);
    if (!list.some((p) => p.status === 'pending')) setFilter('all');
  }
  useEffect(() => void load(), []);

  if (profile?.role !== 'admin') return <div className="page"><div className="warn">Admin only.</div></div>;

  async function patch(id: string, p: Partial<Profile>) {
    setErr('');
    const { error } = await supabase!.from('profiles').update(p).eq('id', id);
    if (error) setErr(error.message.includes('profiles_device_id_key') ? `Device ID ${p.device_id} is already given to someone else.` : error.message);
    await load();
  }

  const shown = (rows ?? []).filter((r) => filter === 'all' || r.status === 'pending');
  const nPending = (rows ?? []).filter((r) => r.status === 'pending').length;

  return (
    <div className="page">
      <div className="card">
        <div className="row">
          <button className="btn ghost" onClick={() => navigate('/settings')}>← {t('settings')}</button>
          <div className="card-title grow">👥 {t('manage_users')}</div>
          <button className="btn" onClick={load}>↻</button>
        </div>
        <p className="hint">
          New accounts are <b>pending</b> and cannot collect or upload anything. Approve the people on your team and give each phone its own device ID
          (letters and digits, up to 6, e.g. P1). Blocking removes access immediately when their phone is next online; their uploaded records stay in the database.
        </p>
        <div className="chips">
          <button className={`chip ${filter === 'pending' ? 'on' : ''}`} onClick={() => setFilter('pending')}>{t('pending')} ({nPending})</button>
          <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>All ({rows?.length ?? 0})</button>
        </div>
        {err && <div className="warn">{err}</div>}
      </div>
      {rows === null && <div className="muted">…</div>}
      {shown.map((r) => (
        <UserCard key={r.id} r={r} self={r.id === profile.id} onPatch={(p) => patch(r.id, p)} />
      ))}
      {rows && shown.length === 0 && <div className="card muted">No accounts here.</div>}
    </div>
  );
}

function UserCard({ r, self, onPatch }: { r: Row; self: boolean; onPatch: (p: Partial<Profile>) => void }) {
  const { t } = useT();
  const [dev, setDev] = useState(r.device_id ?? '');
  useEffect(() => setDev(r.device_id ?? ''), [r.device_id]);
  const badge = r.status === 'approved' ? 'saved' : r.status === 'blocked' ? 'void' : 'draft';
  return (
    <div className="card">
      <div className="row">
        <div className="grow">
          <b>{r.full_name || '—'}</b> {r.role === 'admin' && <span className="pill">{t('lead_researcher')}</span>} {self && <span className="pill">you</span>}
          <div className="mono small">{r.email}</div>
          <div className="muted small">
            Registered {r.created_at.slice(0, 10)} · {r.n_records} records online
            {r.approved_at ? ` · approved ${r.approved_at.slice(0, 10)}` : ''}
          </div>
        </div>
        <span className={`status ${badge}`}>{t(r.status)}</span>
      </div>
      <label className="field">
        <span className="lbl">{t('device_id')}</span>
        <div className="numrow">
          <input value={dev} maxLength={6} placeholder="P1" onChange={(e) => setDev(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          <button className="btn" disabled={dev === (r.device_id ?? '')} onClick={() => onPatch({ device_id: dev || null })}>✔</button>
        </div>
      </label>
      {!self && (
        <div className="row">
          {r.status !== 'approved' && (
            <button className="btn primary" onClick={() => onPatch({ status: 'approved' })}>✔ {t('approve')}</button>
          )}
          {r.status !== 'blocked' && (
            <button className="btn danger" onClick={() => confirm(`${t('block')} ${r.email}?`) && onPatch({ status: 'blocked' })}>{t('block')}</button>
          )}
          {r.status === 'approved' && (
            <button className="btn ghost" onClick={() => confirm(`${r.role === 'admin' ? t('make_surveyor') : t('make_admin')}: ${r.email}?`) && onPatch({ role: r.role === 'admin' ? 'surveyor' : 'admin' })}>
              {r.role === 'admin' ? t('make_surveyor') : t('make_admin')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
