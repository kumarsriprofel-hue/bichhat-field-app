import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useT } from '../i18n';
import { fmtBytes, navigate, useSettings } from '../hooks';
import { NumberInput, useDialog } from '../components/inputs';
import { cachedTileCount, clearTiles, downloadTiles, tileList } from '../tiles';
import { importBackup, MergeReport, runBackup } from '../export/backup';
import { buildPublicationExport } from '../export/publication';
import { downloadBlob } from '../export/util';
import { clearDemoData, loadDemoData } from '../demo';
import { CloudCard } from '../cloud/CloudCard';

export function SettingsScreen() {
  const { t } = useT();
  const { s, update } = useSettings();
  const [team, setTeam] = useState(s.team.join('\n'));
  useEffect(() => setTeam(s.team.join('\n')), [s.team.join('|')]);

  return (
    <div className="page">
      <div className="card">
        <div className="card-title">⚙ {t('settings')}</div>
        <label className="field">
          <span className="lbl">{t('language')}</span>
          <div className="chips">
            <button className={`chip big ${s.lang === 'en' ? 'on' : ''}`} onClick={() => update({ lang: 'en' })}>
              English
            </button>
            <button className={`chip big ${s.lang === 'bn' ? 'on' : ''}`} onClick={() => update({ lang: 'bn' })}>
              বাংলা
            </button>
          </div>
        </label>
        <label className="field">
          <span className="lbl">
            {t('device_id')} <span className="req">*</span>
          </span>
          <input
            value={s.device_id}
            maxLength={6}
            onChange={(e) => update({ device_id: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
            placeholder="P1"
          />
          <span className="hint">Letters and digits only. Use a different ID on every phone. Do not change it after collecting data.</span>
        </label>
        <label className="field">
          <span className="lbl">
            {t('team_list')} <span className="req">*</span>
          </span>
          <textarea
            rows={4}
            value={team}
            placeholder="One name per line"
            onChange={(e) => setTeam(e.target.value)}
            onBlur={() =>
              update({
                team: team
                  .split('\n')
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          />
        </label>
        <label className="field">
          <span className="lbl">
            {t('surveyor')} <span className="req">*</span>
          </span>
          <select value={s.surveyor} onChange={(e) => update({ surveyor: e.target.value })}>
            <option value="">—</option>
            {s.team.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="lbl">
            {t('gps_threshold')} <span className="unit">[m]</span>
          </span>
          <div className="numrow">
            <NumberInput value={s.gps_threshold_m} onChange={(v) => v != null && v > 0 && update({ gps_threshold_m: v })} />
            <span className="unit-box">m</span>
          </div>
        </label>
      </div>

      <CloudCard />
      <ConsentSettings />
      <TileSettings />
      <BackupSettings />
      <ExportSettings />
      <ContactList />
      <DemoSettings />

      <div className="card small muted">
        Bichhat Field Survey v{__APP_VERSION__} · Map data © OpenStreetMap contributors · <button className="linklike" onClick={() => navigate('/guide')}>User guide</button>
      </div>
    </div>
  );
}

function ConsentSettings() {
  const { t } = useT();
  const { s, update } = useSettings();
  const [bn, setBn] = useState(s.consent_text_bn);
  const [en, setEn] = useState(s.consent_text_en);
  return (
    <div className="card">
      <div className="card-title">📝 {t('consent_text')}</div>
      {!s.consent_text_bn.trim() && <div className="warn">PLACEHOLDER — paste the ethics-approved consent statement. Interviews cannot start until the Bangla text is entered.</div>}
      <label className="field">
        <span className="lbl">বাংলা</span>
        <textarea rows={5} lang="bn" value={bn} onChange={(e) => setBn(e.target.value)} onBlur={() => update({ consent_text_bn: bn })} />
      </label>
      <label className="field">
        <span className="lbl">English</span>
        <textarea rows={4} value={en} onChange={(e) => setEn(e.target.value)} onBlur={() => update({ consent_text_en: en })} />
      </label>
      <span className="hint">The consent text is included in backups so other phones can import it.</span>
    </div>
  );
}

function TileSettings() {
  const { t } = useT();
  const { s, update } = useSettings();
  const [count, setCount] = useState<number | null>(null);
  const [prog, setProg] = useState<{ done: number; failed: number; total: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const urls = tileList(s.tiles_center_lat, s.tiles_center_lon, s.tiles_radius_km);
  const refresh = () => cachedTileCount().then(setCount);
  useEffect(() => {
    refresh();
  }, []);

  async function start() {
    if (!navigator.onLine) return alert('You are offline. Connect to the internet first.');
    abort.current = new AbortController();
    setProg({ done: 0, failed: 0, total: urls.length });
    await downloadTiles(urls, (done, failed) => setProg({ done, failed, total: urls.length }), abort.current.signal);
    abort.current = null;
    await update({ tiles_downloaded_utc: new Date().toISOString() });
    refresh();
  }

  return (
    <div className="card">
      <div className="card-title">🗺 {t('map_tiles')}</div>
      <p className="hint">
        Downloads OpenStreetMap tiles for the whole study area at zoom 10–14 and, around the centre below, zoom 15–17. OpenStreetMap does not allow bulk downloads, so keep the radius small (≤ 5 km). Tiles you view while online are also kept.
      </p>
      <div className="grid3">
        <label className="field">
          <span className="lbl">Centre lat</span>
          <NumberInput value={s.tiles_center_lat} onChange={(v) => v != null && update({ tiles_center_lat: v })} />
        </label>
        <label className="field">
          <span className="lbl">Centre lon</span>
          <NumberInput value={s.tiles_center_lon} onChange={(v) => v != null && update({ tiles_center_lon: v })} />
        </label>
        <label className="field">
          <span className="lbl">Radius [km]</span>
          <NumberInput value={s.tiles_radius_km} onChange={(v) => v != null && v > 0 && v <= 8 && update({ tiles_radius_km: v })} />
        </label>
      </div>
      <div className="row">
        <button
          className="btn"
          onClick={() =>
            navigator.geolocation?.getCurrentPosition((p) => update({ tiles_center_lat: +p.coords.latitude.toFixed(5), tiles_center_lon: +p.coords.longitude.toFixed(5) }))
          }
        >
          ◎ Use my position
        </button>
        <button className="btn" onClick={() => update({ tiles_center_lat: 22.4134311, tiles_center_lon: 89.2151655 })}>
          ★ Bichhat
        </button>
      </div>
      <div className="muted small">
        {urls.length} tiles (≈ {fmtBytes(urls.length * 15000)}) · cached now: {count ?? '…'}
        {s.tiles_downloaded_utc && ` · last download ${new Date(s.tiles_downloaded_utc).toLocaleString()}`}
      </div>
      {prog && (
        <div className="progress">
          <div style={{ width: `${((prog.done + prog.failed) / prog.total) * 100}%` }} />
          <span>
            {prog.done}/{prog.total} {prog.failed ? `· ${prog.failed} failed` : ''}
          </span>
        </div>
      )}
      <div className="row">
        {abort.current ? (
          <button className="btn danger" onClick={() => abort.current?.abort()}>
            ■ Stop
          </button>
        ) : (
          <button className="btn primary" onClick={start}>
            ⬇ Download tiles
          </button>
        )}
        <button className="btn ghost" onClick={async () => (await clearTiles(), refresh())}>
          Clear tiles
        </button>
      </div>
    </div>
  );
}

function BackupSettings() {
  const { t } = useT();
  const { s, update } = useSettings();
  const [busy, setBusy] = useState(false);
  const [reports, setReports] = useState<MergeReport[]>([]);
  const [err, setErr] = useState('');
  const inp = useRef<HTMLInputElement>(null);
  return (
    <div className="card">
      <div className="card-title">💾 {t('backup_restore')}</div>
      <p className="hint">The backup is one .zip file (records, photos, audio) saved to Downloads. Copy it to a laptop or share it every evening. The private contact list is never included.</p>
      <div className="muted small">
        {t('last_backup')}: {s.last_backup_utc ? new Date(s.last_backup_utc).toLocaleString() : t('never')}
      </div>
      <div className="row">
        <button
          className="btn primary big"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await runBackup();
              await update({ last_backup_utc: new Date().toISOString() });
            } catch (e) {
              setErr(String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          💾 {busy ? '…' : t('backup_now')}
        </button>
        <button className="btn" disabled={busy} onClick={() => inp.current?.click()}>
          ⬆ Import / merge backups
        </button>
      </div>
      <input
        ref={inp}
        type="file"
        accept=".zip,application/zip"
        multiple
        hidden
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          setBusy(true);
          setErr('');
          const out: MergeReport[] = [];
          for (const f of files) {
            try {
              out.push(await importBackup(f));
            } catch (x) {
              setErr(`${f.name}: ${(x as Error).message}`);
            }
          }
          // adopt consent text / team from an imported backup if this phone has none
          const withS = out.find((r) => r.settings?.consent_text_bn);
          if (!s.consent_text_bn.trim() && withS) await update({ consent_text_bn: withS.settings!.consent_text_bn!, consent_text_en: withS.settings!.consent_text_en ?? '' });
          const withT = out.find((r) => r.settings?.team?.length);
          if (!s.team.length && withT) await update({ team: withT.settings!.team! });
          setReports(out);
          setBusy(false);
          e.target.value = '';
        }}
      />
      {err && <div className="warn">{err}</div>}
      {reports.map((r) => (
        <div key={r.file} className="report">
          <b>{r.file}</b> (device {r.device}): {r.added} added, {r.updated} updated, {r.identical} identical, {r.photos_added} photos, {r.audio_added} audio
          {r.conflicts.length > 0 && (
            <div className="warn">
              {r.conflicts.length} conflict(s) — the most recently edited version was kept and both edit histories combined:
              <ul>
                {r.conflicts.map((c) => (
                  <li key={c.record_id} className="mono small">
                    {c.record_id}: kept {c.kept} (local {c.local_updated}, incoming {c.incoming_updated}) · {c.differing_fields.join(', ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function ExportSettings() {
  const { t } = useT();
  const [freeText, setFreeText] = useState(false);
  const [exact, setExact] = useState(false);
  const [busy, setBusy] = useState('');
  const [res, setRes] = useState<string>('');
  return (
    <div className="card">
      <div className="card-title">📦 {t('export_pub')}</div>
      <p className="hint">Creates the supplementary-material zip: Excel workbook (README, Data_Dictionary, S5–S15), CSV files, GeoJSON, KML, photos with manifest, crest summary, checksums, export log and METHODS_FIELD.md. Only saved, non-void, non-demo records are included.</p>
      <label className="inline">
        <input type="checkbox" checked={freeText} onChange={(e) => setFreeText(e.target.checked)} /> Include interview free text (may identify people)
      </label>
      <label className="inline">
        <input type="checkbox" checked={exact || freeText} disabled={freeText} onChange={(e) => setExact(e.target.checked)} /> Include exact interview locations (otherwise rounded to ~100 m)
      </label>
      <button
        className="btn primary big"
        disabled={!!busy}
        onClick={async () => {
          setBusy('…');
          setRes('');
          try {
            const r = await buildPublicationExport({ includeFreeText: freeText, exactInterviewLocations: exact || freeText }, (st) => setBusy(st));
            await downloadBlob(r.blob, r.name);
            setRes(`✔ ${r.name}: ${r.total} records, ${r.photos} photos, ${r.flagged} flagged. Excluded: ${r.excluded.void} void, ${r.excluded.draft} drafts, ${r.excluded.demo} demo.`);
          } catch (e) {
            setRes(`✖ ${(e as Error).message}`);
          } finally {
            setBusy('');
          }
        }}
      >
        📦 {busy ? `${busy}…` : t('export_pub')}
      </button>
      {res && <div className={res.startsWith('✔') ? 'okmsg' : 'warn'}>{res}</div>}
    </div>
  );
}

function ContactList() {
  const { t } = useT();
  const contacts = useLiveQuery(() => db.contacts.toArray(), []) ?? [];
  const [open, setOpen] = useState(false);
  const [c, setC] = useState({ code: '', name: '', phone: '', village: '', note: '' });
  return (
    <div className="card">
      <div className="card-title">🔒 {t('contacts')}</div>
      <p className="hint">Names and phone numbers of respondents, linked only by respondent code. Kept on this phone only: never exported, never in backups.</p>
      <button className="btn" onClick={() => setOpen(!open)}>
        {open ? t('close') : `${contacts.length} …`}
      </button>
      {open && (
        <>
          <div className="grid2">
            {(['code', 'name', 'phone', 'village'] as const).map((k) => (
              <input key={k} placeholder={k} value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })} />
            ))}
          </div>
          <button
            className="btn"
            disabled={!c.code || !c.name}
            onClick={async () => {
              await db.contacts.put(c);
              setC({ code: '', name: '', phone: '', village: '', note: '' });
            }}
          >
            + Add
          </button>
          <ul className="small">
            {contacts.map((x) => (
              <li key={x.code}>
                <b>{x.code}</b> {x.name} {x.phone} {x.village}{' '}
                <button className="btn tiny" onClick={() => db.contacts.delete(x.code)}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function DemoSettings() {
  const { t } = useT();
  const { s, update } = useSettings();
  const dlg = useDialog();
  const [n, setN] = useState<number | null>(null);
  const refresh = () => db.records.filter((r) => r.demo).count().then(setN);
  useEffect(() => {
    refresh();
  }, [s.demo_mode]);
  return (
    <div className="card">
      <div className="card-title">🎓 {t('demo_mode')}</div>
      <p className="hint">Practice mode. While on, new records are saved as DEMO records (device DEMO), all screens show only demo data, and nothing is ever included in the publication export. Turn it off before real fieldwork.</p>
      <div className="chips">
        <button className={`chip big ${s.demo_mode ? 'on' : ''}`} onClick={() => !s.demo_mode && update({ demo_mode: true, active_session_id: s.other_session_id, other_session_id: s.active_session_id })}>
          ON
        </button>
        <button className={`chip big ${!s.demo_mode ? 'on' : ''}`} onClick={() => s.demo_mode && update({ demo_mode: false, active_session_id: s.other_session_id, other_session_id: s.active_session_id })}>
          OFF
        </button>
      </div>
      <div className="muted small">{n ?? '…'} demo records stored</div>
      <div className="row">
        <button
          className="btn"
          onClick={async () => {
            const sid = await loadDemoData();
            await update(s.demo_mode ? { active_session_id: sid } : { demo_mode: true, active_session_id: sid, other_session_id: s.active_session_id });
            refresh();
          }}
        >
          Load sample data
        </button>
        <button
          className="btn ghost"
          onClick={async () => {
            if (await dlg.ask('Remove all DEMO records, photos and audio from this phone? Real records are not touched.')) {
              await clearDemoData();
              if (s.demo_mode) await update({ active_session_id: null });
              refresh();
            }
          }}
        >
          Remove demo data
        </button>
      </div>
      {dlg.node}
    </div>
  );
}
