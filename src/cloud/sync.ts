// Two-way link between this phone (IndexedDB, works offline) and the online Supabase database.
//
// Upload (every approved surveyor): saved, non-demo records and their photos are pushed when the
// phone is online. The phone stays the working copy; nothing is ever deleted online or here.
// Interview audio and the private contact list are never uploaded.
//
// Download (admin only): every record and photo in the database is merged into this device with the
// same rules as importing a backup, so the publication export can be built from the online data.
import { useEffect, useState } from 'react';
import { db, setSetting } from '../db';
import { mergeRecord, MergeCounts } from '../export/backup';
import { extFor } from '../export/util';
import type { Photo, Rec } from '../types';
import { PHOTO_BUCKET, supabase } from './client';

const BATCH = 100;

/** Changes whenever a record is edited, saved again or voided. */
export const recVersion = (r: Rec) => `${r.updated_utc}|${r.history.length}|${r.void ? 1 : 0}`;

/** Records that belong in the online database. */
export const uploadable = (r: Rec) => !r.demo && r.status === 'saved';

/** Row for public.records. `owner` is filled in by the database from the signed-in user. */
export function recordRow(r: Rec) {
  return {
    record_id: r.record_id,
    form: r.form,
    device_id: r.device_id,
    surveyor: r.surveyor,
    session_id: r.session_id,
    local_date: r.local_date || null,
    status: r.status,
    void: r.void,
    quality_flag: r.quality_flag,
    lat: r.gps?.lat ?? null,
    lon: r.gps?.lon ?? null,
    acc_m: r.gps?.acc_m ?? null,
    updated_utc: r.updated_utc,
    rec: r,
  };
}

export const photoPath = (uid: string, p: Pick<Photo, 'record_id' | 'photo_id' | 'mime'>) => `${uid}/${p.record_id}/${p.photo_id}.${extFor(p.mime, 'jpg')}`;

export function photoRow(uid: string, p: Photo) {
  return {
    photo_id: p.photo_id,
    record_id: p.record_id,
    path: photoPath(uid, p),
    n: p.n,
    kind: p.kind,
    caption: p.caption,
    time_utc: p.time_utc || null,
    time_local: p.time_local,
    lat: p.lat,
    lon: p.lon,
    acc_m: p.acc_m,
    bearing_deg: p.bearing_deg,
    mime: p.mime,
    original_name: p.original_name,
  };
}

// ── status shared with the screens ─────────────────────────────────────────
export interface SyncState {
  running: boolean;
  step: string;
  error: string;
  lastResult: string;
}
let state: SyncState = { running: false, step: '', error: '', lastResult: '' };
const listeners = new Set<(s: SyncState) => void>();
function set(p: Partial<SyncState>) {
  state = { ...state, ...p };
  listeners.forEach((l) => l(state));
}
export function useSyncState() {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    return () => void listeners.delete(setS);
  }, []);
  return s;
}

/** Number of records and photos on this phone not yet in the online database. */
export async function pendingCounts(): Promise<{ records: number; photos: number }> {
  const [recs, synced, photos] = await Promise.all([db.records.filter(uploadable).toArray(), db.sync.toArray(), db.photos.filter((p) => !p.demo).toArray()]);
  const done = new Map(synced.map((x) => [x.id, x.key]));
  const recIds = new Set(recs.map((r) => r.record_id));
  return {
    records: recs.filter((r) => done.get(`rec:${r.record_id}`) !== recVersion(r)).length,
    photos: photos.filter((p) => recIds.has(p.record_id) && !done.has(`photo:${p.photo_id}`)).length,
  };
}

async function currentUid(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

let running: Promise<void> | null = null;

/** Upload everything not yet online. Safe to call often: runs once at a time and skips when offline. */
export function syncNow(): Promise<void> {
  if (running) return running;
  running = doSync().finally(() => (running = null));
  return running;
}

async function doSync() {
  if (!supabase || !navigator.onLine) return;
  const uid = await currentUid();
  if (!uid) return;
  set({ running: true, error: '', step: 'records' });
  const errors: string[] = [];
  let upRecs = 0;
  let upPhotos = 0;
  try {
    // 1. Records
    const recs = await db.records.filter(uploadable).toArray();
    const done = new Map((await db.sync.toArray()).map((x) => [x.id, x.key]));
    const todo = recs.filter((r) => done.get(`rec:${r.record_id}`) !== recVersion(r));
    for (let i = 0; i < todo.length; i += BATCH) {
      const chunk = todo.slice(i, i + BATCH);
      const { error } = await supabase.from('records').upsert(chunk.map(recordRow), { onConflict: 'record_id' });
      if (error) {
        // Retry one by one so a single refused record does not block the others.
        for (const r of chunk) {
          const { error: e1 } = await supabase.from('records').upsert(recordRow(r), { onConflict: 'record_id' });
          if (e1) errors.push(`${r.record_id}: ${e1.message}`);
          else {
            await db.sync.put({ id: `rec:${r.record_id}`, key: recVersion(r), at: new Date().toISOString() });
            upRecs++;
          }
        }
      } else {
        const at = new Date().toISOString();
        await db.sync.bulkPut(chunk.map((r) => ({ id: `rec:${r.record_id}`, key: recVersion(r), at })));
        upRecs += chunk.length;
      }
    }

    // 2. Photos of records that are online
    set({ step: 'photos' });
    const online = new Set((await db.sync.toArray()).filter((x) => x.id.startsWith('rec:')).map((x) => x.id.slice(4)));
    const photoIds = (await db.photos.toCollection().primaryKeys()) as string[];
    const syncedPhotos = new Set((await db.sync.toArray()).filter((x) => x.id.startsWith('photo:')).map((x) => x.id.slice(6)));
    for (const id of photoIds) {
      if (syncedPhotos.has(id)) continue;
      const p = await db.photos.get(id);
      if (!p || p.demo || !online.has(p.record_id)) continue;
      set({ step: `photo ${upPhotos + 1}` });
      const path = photoPath(uid, p);
      const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, p.original, { contentType: p.mime || 'image/jpeg', upsert: true });
      if (up.error) {
        errors.push(`${p.photo_id}: ${up.error.message}`);
        continue;
      }
      const { error } = await supabase.from('photos').upsert(photoRow(uid, p), { onConflict: 'photo_id' });
      if (error) {
        errors.push(`${p.photo_id}: ${error.message}`);
        continue;
      }
      await db.sync.put({ id: `photo:${p.photo_id}`, key: '1', at: new Date().toISOString() });
      upPhotos++;
    }
    await setSetting('last_sync_utc', new Date().toISOString());
    set({ lastResult: `${upRecs} records, ${upPhotos} photos uploaded` });
  } catch (e) {
    errors.push((e as Error).message || String(e));
  } finally {
    set({ running: false, step: '', error: errors.slice(0, 5).join('\n') + (errors.length > 5 ? `\n… and ${errors.length - 5} more` : '') });
  }
}

/** Start automatic uploads: now, whenever the phone comes online, and every 3 minutes. */
export function startAutoSync(): () => void {
  const go = () => void syncNow();
  go();
  window.addEventListener('online', go);
  const t = window.setInterval(go, 3 * 60 * 1000);
  return () => {
    window.removeEventListener('online', go);
    clearInterval(t);
  };
}

export interface PullReport extends MergeCounts {
  photos_added: number;
  photo_errors: number;
}

/** Admin: download every record and photo from the database and merge them into this device. */
export async function pullAll(onStep: (s: string) => void): Promise<PullReport> {
  if (!supabase) throw new Error('Database not configured');
  const rep: PullReport = { added: 0, identical: 0, updated: 0, conflicts: [], photos_added: 0, photo_errors: 0 };
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    onStep(`records ${from}…`);
    const { data, error } = await supabase.from('records').select('rec').order('record_id').range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      const inc = row.rec as Rec;
      await mergeRecord(inc, rep);
      // Mark as already online when this device now holds exactly the online version.
      const loc = await db.records.get(inc.record_id);
      if (loc && recVersion(loc) === recVersion(inc)) await db.sync.put({ id: `rec:${inc.record_id}`, key: recVersion(inc), at: new Date().toISOString() });
    }
    if (!data || data.length < PAGE) break;
  }
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('photos').select('*').order('photo_id').range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const m of data ?? []) {
      if (await db.photos.get(m.photo_id)) continue;
      onStep(`photo ${rep.photos_added + 1}`);
      const dl = await supabase.storage.from(PHOTO_BUCKET).download(m.path);
      if (dl.error || !dl.data) {
        rep.photo_errors++;
        continue;
      }
      const blob = new Blob([dl.data], { type: m.mime || 'image/jpeg' });
      await db.photos.add({
        photo_id: m.photo_id,
        record_id: m.record_id,
        n: m.n,
        kind: m.kind ?? '',
        caption: m.caption ?? '',
        time_utc: m.time_utc ?? '',
        time_local: m.time_local ?? '',
        lat: m.lat,
        lon: m.lon,
        acc_m: m.acc_m,
        bearing_deg: m.bearing_deg,
        mime: m.mime ?? 'image/jpeg',
        original_name: m.original_name ?? '',
        original: blob,
        thumb: blob,
        demo: false,
      });
      await db.sync.put({ id: `photo:${m.photo_id}`, key: '1', at: new Date().toISOString() });
      rep.photos_added++;
    }
    if (!data || data.length < PAGE) break;
  }
  return rep;
}
