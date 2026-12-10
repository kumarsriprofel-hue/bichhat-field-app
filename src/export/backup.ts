import JSZip from 'jszip';
import { db, getSettings } from '../db';
import type { Audio, HistEntry, Photo, Rec } from '../types';
import { downloadBlob, extFor, stamp } from './util';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

/** Full backup: backup.json + original photos + thumbnails + audio. The private contact list is NOT included. */
export async function buildBackup(): Promise<{ blob: Blob; name: string }> {
  const s = await getSettings();
  const [records, photos, audio] = await Promise.all([db.records.toArray(), db.photos.toArray(), db.audio.toArray()]);
  const zip = new JSZip();
  const photoMeta = photos.map(({ original, thumb, ...m }) => ({ ...m, file: `photos/${m.photo_id}.${extFor(m.mime, 'jpg')}`, thumb_file: `thumbs/${m.photo_id}.jpg` }));
  const audioMeta = audio.map(({ blob, ...m }) => ({ ...m, file: `audio/${m.audio_id}.${extFor(m.mime, 'webm')}` }));
  const { consent_text_bn, consent_text_en, team, gps_threshold_m } = s;
  zip.file(
    'backup.json',
    JSON.stringify(
      {
        app: 'bichhat-field-app',
        app_version: APP_VERSION,
        backup_format: 1,
        created_utc: new Date().toISOString(),
        device_id: s.device_id,
        settings: { consent_text_bn, consent_text_en, team, gps_threshold_m },
        records,
        photos: photoMeta,
        audio: audioMeta,
      },
      null,
      1,
    ),
  );
  for (const p of photos) {
    zip.file(`photos/${p.photo_id}.${extFor(p.mime, 'jpg')}`, p.original, { compression: 'STORE' });
    zip.file(`thumbs/${p.photo_id}.jpg`, p.thumb, { compression: 'STORE' });
  }
  for (const a of audio) zip.file(`audio/${a.audio_id}.${extFor(a.mime, 'webm')}`, a.blob, { compression: 'STORE' });
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { blob, name: `bichhat_backup_${s.device_id || 'device'}_${stamp()}.zip` };
}

export async function runBackup() {
  const { blob, name } = await buildBackup();
  await downloadBlob(blob, name);
}

export interface MergeReport {
  file: string;
  device: string;
  added: number;
  identical: number;
  updated: number;
  conflicts: { record_id: string; kept: 'local' | 'incoming'; local_updated: string; incoming_updated: string; differing_fields: string[] }[];
  photos_added: number;
  audio_added: number;
  settings?: { consent_text_bn?: string; consent_text_en?: string; team?: string[] };
}

function stable(r: Rec) {
  const { history, ...rest } = r;
  return JSON.stringify(rest, Object.keys(rest).sort());
}

function mergeHistory(a: HistEntry[], b: HistEntry[]) {
  const key = (h: HistEntry) => `${h.time_utc}|${h.field}|${h.surveyor}|${JSON.stringify(h.new)}`;
  const m = new Map<string, HistEntry>();
  for (const h of [...a, ...b]) m.set(key(h), h);
  return [...m.values()].sort((x, y) => x.time_utc.localeCompare(y.time_utc));
}

function diffFields(a: Rec, b: Rec) {
  const out: string[] = [];
  const keys = new Set([...Object.keys(a.data ?? {}), ...Object.keys(b.data ?? {})]);
  for (const k of keys) if (JSON.stringify(a.data?.[k] ?? null) !== JSON.stringify(b.data?.[k] ?? null)) out.push(`data.${k}`);
  for (const k of ['gps', 'quality_flag', 'quality_reason', 'notes', 'void', 'void_reason', 'status'] as const) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(k);
  return out;
}

export type MergeCounts = Pick<MergeReport, 'added' | 'identical' | 'updated' | 'conflicts'>;

/**
 * Merge one incoming record (from a backup or the online database) into this device.
 * New records are added. If both sides differ, the version with the later updated_utc is kept,
 * edit histories are combined, and a conflict is reported.
 */
export async function mergeRecord(inc: Rec, rep: MergeCounts) {
  const loc = await db.records.get(inc.record_id);
  if (!loc) {
    await db.records.add(inc);
    rep.added++;
    return;
  }
  if (stable(loc) === stable(inc)) {
    if (inc.history.length !== loc.history.length) await db.records.put({ ...loc, history: mergeHistory(loc.history, inc.history) });
    rep.identical++;
    return;
  }
  const incomingNewer = inc.updated_utc > loc.updated_utc;
  const kept = incomingNewer ? inc : loc;
  await db.records.put({ ...kept, history: mergeHistory(loc.history, inc.history) });
  // If one side's edit history contains all of the other's, it is a plain update.
  // If both sides have edits the other lacks (or a draft differs), report a conflict.
  const hk = (h: HistEntry) => `${h.time_utc}|${h.field}|${h.surveyor}|${JSON.stringify(h.new)}`;
  const lk = new Set(loc.history.map(hk));
  const ik = new Set(inc.history.map(hk));
  const incHasAll = [...lk].every((k) => ik.has(k));
  const locHasAll = [...ik].every((k) => lk.has(k));
  const plain =
    (incomingNewer && loc.status === 'draft' && loc.history.length === 0) ||
    (!incomingNewer && inc.status === 'draft' && inc.history.length === 0) ||
    (incomingNewer && incHasAll && inc.history.length > loc.history.length) || (!incomingNewer && locHasAll && loc.history.length > inc.history.length);
  if (plain) {
    if (incomingNewer) rep.updated++;
  } else {
    rep.conflicts.push({ record_id: inc.record_id, kept: incomingNewer ? 'incoming' : 'local', local_updated: loc.updated_utc, incoming_updated: inc.updated_utc, differing_fields: diffFields(loc, inc) });
  }
}

/**
 * Merge a backup from this or another device. Records are matched by record_id.
 * New records are added. If both sides differ, the version with the later updated_utc is kept,
 * edit histories are combined, and the conflict is reported.
 */
export async function importBackup(file: File): Promise<MergeReport> {
  const zip = await JSZip.loadAsync(file);
  const j = JSON.parse(await zip.file('backup.json')!.async('string'));
  if (j.app !== 'bichhat-field-app') throw new Error('Not a Bichhat field app backup');
  const rep: MergeReport = { file: file.name, device: j.device_id, added: 0, identical: 0, updated: 0, conflicts: [], photos_added: 0, audio_added: 0, settings: j.settings };
  for (const inc of j.records as Rec[]) await mergeRecord(inc, rep);
  for (const pm of j.photos as any[]) {
    if (await db.photos.get(pm.photo_id)) continue;
    const original = await zip.file(pm.file)?.async('blob');
    const thumb = await zip.file(pm.thumb_file)?.async('blob');
    if (!original) continue;
    const { file: _f, thumb_file: _t, ...meta } = pm;
    await db.photos.add({ ...(meta as Photo), original: new Blob([original], { type: pm.mime }), thumb: thumb ? new Blob([thumb], { type: 'image/jpeg' }) : original });
    rep.photos_added++;
  }
  for (const am of j.audio as any[]) {
    if (await db.audio.get(am.audio_id)) continue;
    const blob = await zip.file(am.file)?.async('blob');
    if (!blob) continue;
    const { file: _f, ...meta } = am;
    await db.audio.add({ ...(meta as Audio), blob: new Blob([blob], { type: am.mime }) });
    rep.audio_added++;
  }
  return rep;
}
