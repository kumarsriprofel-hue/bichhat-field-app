import { useEffect, useRef, useState } from 'react';
import { applyComputed, FORM_BY_CODE, visibleFields } from '../forms';
import { autosave, commitRecord, db, voidRecord } from '../db';
import { celebrateSave } from '../components/Celebrate';
import { useT } from '../i18n';
import { navigate, useSettings } from '../hooks';
import { GpsPanel } from '../components/GpsPanel';
import { FieldView } from '../components/FieldView';
import { PhotoBlock, AudioBlock } from '../components/Media';
import { Chips, useDialog } from '../components/inputs';
import { loadRefs, refDataFor, Refs } from '../refs';
import { validate } from '../validate';
import { findDuplicates } from '../lib/calc';
import type { Data, GpsData, Rec } from '../types';
import { syncNow } from '../cloud/sync';

export function RecordEdit({ id }: { id: string }) {
  const { t, tl } = useT();
  const { s, update } = useSettings();
  const [rec, setRec] = useState<Rec | null>(null);
  const [refs, setRefs] = useState<Refs | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: React.ReactNode } | null>(null);
  const [showHist, setShowHist] = useState(false);
  const dlg = useDialog();
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    loadRefs().then(setRefs).catch(() => setRefs(null));
  }, []);

  useEffect(() => {
    (async () => {
      const r = await db.records.get(id);
      if (!r) return;
      if (r.status === 'saved') {
        const dr = await db.drafts.get(id);
        if (dr && (await dlg.ask(t('resume_edit'), t('ok')))) return setRec(dr.rec);
        if (dr) await db.drafts.delete(id);
      }
      setRec(r);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!rec) return <div className="page">…{dlg.node}</div>;
  const form = FORM_BY_CODE[rec.form];
  const ctx = { gps: rec.gps, sw26: refs?.sw26?.byDate };

  function change(next: Rec) {
    const data = applyComputed(form, next.data, { gps: next.gps, sw26: refs?.sw26?.byDate });
    const r = { ...next, data };
    setRec(r);
    setMsg(null);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => autosave(r), 400);
  }
  const patchData = (p: Data) => change({ ...rec, data: { ...rec.data, ...p } });
  const setGps = (g: GpsData | null) => change({ ...rec, gps: g, ref: g && refs ? refDataFor(refs, g.lat, g.lon) : null });

  async function save() {
    if (!rec) return;
    if (rec.void) return;
    const v = validate(form, rec, s.gps_threshold_m, tl);
    const problems: string[] = [...v.missing];
    if (v.gps === 'missing') problems.push(t('gps_required'));
    if (v.gps === 'override_needed') problems.push(t('gps_override'));
    if (v.quality_reason_missing) problems.push(`${t('quality')}: ${t('quality_reason')}`);
    if (problems.length) {
      setMsg({ kind: 'err', text: <>{t('required_missing')} <b>{problems.join(' · ')}</b></> });
      return;
    }
    if (v.range.length) {
      const ok = await dlg.ask(
        <>
          <p>{t('confirm_range')}</p>
          <ul>
            {v.range.map((r) => (
              <li key={r.key}>
                {r.label}: <b>{r.value}</b> {r.unit} (usual {r.min} – {r.max})
              </li>
            ))}
          </ul>
        </>,
        t('save_anyway'),
      );
      if (!ok) return;
    }
    if (rec.gps) {
      const others = await db.records.where('local_date').equals(rec.local_date).filter((o) => o.form === rec.form && o.status === 'saved').toArray();
      const dups = findDuplicates(
        { record_id: rec.record_id, form: rec.form, local_date: rec.local_date, lat: rec.gps.lat, lon: rec.gps.lon },
        others.map((o) => ({ record_id: o.record_id, form: o.form, local_date: o.local_date, lat: o.gps?.lat ?? null, lon: o.gps?.lon ?? null, void: o.void })),
      );
      if (dups.length && !(await dlg.ask(<>{t('duplicate_warn')} <b>{dups.map((d) => d.record_id).join(', ')}</b></>, t('save_anyway')))) return;
    }
    clearTimeout(timer.current);
    const saved = await commitRecord(rec, s.surveyor);
    setRec(saved);
    if (saved.form === 'SESSION' && !s.active_session_id) await update({ active_session_id: saved.record_id });
    setMsg({ kind: 'ok', text: `✔ ${t('saved')}: ${saved.record_id}` });
    celebrateSave(await db.records.where('local_date').equals(saved.local_date).filter((r) => r.status === 'saved' && !r.void && r.demo === saved.demo).count());
    void syncNow();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function doVoid() {
    const reason = await dlg.promptText(`${t('void')} ${rec!.record_id}. ${t('void_reason')}:`);
    if (!reason) return;
    await voidRecord(rec!.record_id, reason, s.surveyor);
    void syncNow();
    setRec((await db.records.get(rec!.record_id)) ?? null);
  }

  const fields = visibleFields(form, rec.data);
  const consentStop = rec.form === 'INT' && rec.data.consent_given === 'no';
  const audioAllowed = rec.form !== 'INT' || rec.data.consent_audio === 'yes';

  return (
    <div className="page form-page">
      <div className="form-head" style={{ borderColor: form.color }}>
        <button className="btn ghost" onClick={() => history.back()}>
          ← {t('back')}
        </button>
        <div>
          <div className="form-title">
            {form.icon} {tl(form.title)}
          </div>
          <div className="mono small">
            {rec.record_id} · <span className={`status ${rec.void ? 'void' : rec.status}`}>{rec.void ? t('voided') : rec.status === 'saved' ? t('saved') : t('draft')}</span>
            {rec.demo && <span className="pill demo">DEMO</span>}
          </div>
        </div>
      </div>
      {rec.void && <div className="warn">VOID: {rec.void_reason}</div>}
      {msg?.kind === 'ok' && <div className="okmsg">{msg.text}</div>}
      {!rec.session_id && rec.form !== 'SESSION' && <div className="warn small">{t('no_session')}</div>}

      <fieldset disabled={rec.void}>
        {!(rec.form === 'INT' && rec.data.consent_given !== 'yes') && (
          <GpsPanel gps={rec.gps} refData={rec.ref} threshold={s.gps_threshold_m} required={form.gps === 'required'} onChange={setGps} />
        )}
        <div className="card">
          {fields.map((f) => (
            <FieldView key={f.key} field={f} data={rec.data} ctx={ctx} refs={refs} onPatch={patchData} />
          ))}
          {consentStop && <div className="warn big">{t('consent_stop')}</div>}
        </div>
        {!consentStop && (rec.form !== 'INT' || rec.data.consent_given === 'yes') && (
          <>
            <PhotoBlock rec={rec} kinds={form.photoKinds} />
            <AudioBlock rec={rec} allowed={audioAllowed} />
          </>
        )}
        <div className="card">
          <label className="field">
            <span className="lbl">{t('notes')}</span>
            <textarea rows={3} value={rec.notes} onChange={(e) => change({ ...rec, notes: e.target.value })} />
          </label>
          <div className="field">
            <span className="lbl">{t('quality')}</span>
            <Chips
              options={[
                { v: 'good', l: { en: t('good'), bn: t('good') } },
                { v: 'check', l: { en: t('check'), bn: t('check') } },
                { v: 'doubtful', l: { en: t('doubtful'), bn: t('doubtful') } },
              ]}
              value={rec.quality_flag}
              onChange={(v) => change({ ...rec, quality_flag: v ?? 'good' })}
            />
          </div>
          {rec.quality_flag !== 'good' && (
            <label className="field">
              <span className="lbl">
                {t('quality_reason')} <span className="req">*</span>
              </span>
              <input value={rec.quality_reason} onChange={(e) => change({ ...rec, quality_reason: e.target.value })} />
            </label>
          )}
        </div>
      </fieldset>

      {rec.status === 'saved' && (
        <div className="card">
          <button className="btn ghost" onClick={() => setShowHist(!showHist)}>
            🕘 {t('history')} ({rec.history.length})
          </button>
          {showHist && (
            <div className="table-scroll">
              <table className="grid-table small">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Surveyor</th>
                    <th>Field</th>
                    <th>Old</th>
                    <th>New</th>
                  </tr>
                </thead>
                <tbody>
                  {rec.history.map((h, i) => (
                    <tr key={i}>
                      <td className="mono">{h.time_local.slice(0, 16).replace('T', ' ')}</td>
                      <td>{h.surveyor}</td>
                      <td className="mono">{h.field}</td>
                      <td className="mono clip">{JSON.stringify(h.old)}</td>
                      <td className="mono clip">{JSON.stringify(h.new)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {!rec.void && (
        <div className="savebar">
          {msg?.kind === 'err' && <div className="warn savemsg">{msg.text}</div>}
          <button className="btn primary big grow" onClick={save}>
            💾 {rec.status === 'saved' ? t('save_changes') : t('save')}
          </button>
          <button className="btn danger" onClick={doVoid}>
            {t('void')}
          </button>
        </div>
      )}
      {rec.status === 'saved' && !rec.void && (
        <div className="row">
          <button className="btn" onClick={() => navigate('/new')}>
            + {t('new_record')}
          </button>
        </div>
      )}
      {dlg.node}
    </div>
  );
}
