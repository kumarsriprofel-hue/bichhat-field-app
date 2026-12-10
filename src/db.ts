import Dexie, { Table } from 'dexie';
import type { Audio, Contact, FormCode, HistEntry, Photo, Rec } from './types';
import { dhakaDate, dhakaIso, dhakaYmd, utcIso } from './lib/time';
import { DEFAULT_GPS_THRESHOLD_M } from './lib/constants';

export interface Settings {
  device_id: string;
  team: string[];
  surveyor: string;
  lang: 'en' | 'bn';
  gps_threshold_m: number;
  demo_mode: boolean;
  active_session_id: string | null;
  /** active session of the other mode (real/demo), swapped when demo mode is toggled */
  other_session_id: string | null;
  last_backup_utc: string | null;
  consent_text_bn: string;
  consent_text_en: string;
  tiles_center_lat: number;
  tiles_center_lon: number;
  tiles_radius_km: number;
  tiles_downloaded_utc: string | null;
  respondent_counter: number;
  last_sync_utc: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
  device_id: '',
  team: [],
  surveyor: '',
  lang: 'en',
  gps_threshold_m: DEFAULT_GPS_THRESHOLD_M,
  demo_mode: false,
  active_session_id: null,
  other_session_id: null,
  last_backup_utc: null,
  consent_text_bn: '',
  consent_text_en: '',
  tiles_center_lat: 22.4134311,
  tiles_center_lon: 89.2151655,
  tiles_radius_km: 3,
  tiles_downloaded_utc: null,
  respondent_counter: 0,
  last_sync_utc: null,
};

class FieldDB extends Dexie {
  records!: Table<Rec, string>;
  drafts!: Table<{ record_id: string; rec: Rec; saved_utc: string }, string>;
  photos!: Table<Photo, string>;
  audio!: Table<Audio, string>;
  settings!: Table<{ key: string; value: any }, string>;
  contacts!: Table<Contact, string>;
  /** What has been uploaded to the online database: 'rec:<record_id>' or 'photo:<photo_id>' → version key */
  sync!: Table<{ id: string; key: string; at: string }, string>;

  constructor() {
    super('bichhat-field');
    this.version(1).stores({
      records: 'record_id, form, local_date, surveyor, status, session_id, demo, void',
      drafts: 'record_id',
      photos: 'photo_id, record_id',
      audio: 'audio_id, record_id',
      settings: 'key',
      contacts: 'code',
    });
    // v2: online database sync tracking (no change to existing tables)
    this.version(2).stores({ sync: 'id' });
  }
}

export const db = new FieldDB();

// Ask the browser not to evict our data when storage is low.
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    /* ignore */
  }
  return false;
}

export async function getSettings(): Promise<Settings> {
  const rows = await db.settings.toArray();
  const s: any = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return s as Settings;
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  await db.settings.put({ key, value });
}

export function uid(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Next record ID: <FORM>-<DEVICE>-<YYYYMMDD>-<NNN>. Demo records use device DEMO. */
export async function nextRecordId(form: FormCode, device: string, date = new Date()): Promise<string> {
  const ymd = dhakaYmd(date);
  const prefix = `${form}-${device}-${ymd}-`;
  const existing = await db.records.where('record_id').startsWith(prefix).primaryKeys();
  let max = 0;
  for (const k of existing) {
    const n = parseInt(String(k).slice(prefix.length), 10);
    if (n > max) max = n;
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

export async function createRecord(form: FormCode, s: Settings, data: Record<string, any> = {}): Promise<Rec> {
  const now = new Date();
  const device = s.demo_mode ? 'DEMO' : s.device_id;
  const rec: Rec = {
    record_id: await nextRecordId(form, device, now),
    form,
    device_id: device,
    surveyor: s.surveyor,
    session_id: form === 'SESSION' ? null : s.active_session_id,
    created_utc: utcIso(now),
    created_local: dhakaIso(now),
    updated_utc: utcIso(now),
    updated_local: dhakaIso(now),
    local_date: dhakaDate(now),
    status: 'draft',
    void: false,
    void_reason: '',
    demo: s.demo_mode,
    gps: null,
    ref: null,
    quality_flag: 'good',
    quality_reason: '',
    notes: '',
    data,
    history: [],
  };
  await db.records.add(rec);
  return rec;
}

/** Flatten a record to dotted keys for change tracking. */
function flat(rec: Rec): Record<string, string> {
  const out: Record<string, string> = {};
  const skip = new Set(['history', 'updated_utc', 'updated_local', 'status']);
  for (const [k, v] of Object.entries(rec)) {
    if (skip.has(k)) continue;
    if (k === 'data' && v) for (const [dk, dv] of Object.entries(v)) out[`data.${dk}`] = JSON.stringify(dv ?? null);
    else out[k] = JSON.stringify(v ?? null);
  }
  return out;
}

export function diffRecords(oldRec: Rec, newRec: Rec, surveyor: string): HistEntry[] {
  const a = flat(oldRec);
  const b = flat(newRec);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const now = new Date();
  const out: HistEntry[] = [];
  for (const k of keys) {
    if ((a[k] ?? 'null') !== (b[k] ?? 'null')) {
      out.push({ time_utc: utcIso(now), time_local: dhakaIso(now), surveyor, field: k, old: JSON.parse(a[k] ?? 'null'), new: JSON.parse(b[k] ?? 'null') });
    }
  }
  return out;
}

/** Autosave a record being edited. Drafts are written in place; saved records go to the drafts table until "Save". */
export async function autosave(rec: Rec) {
  if (rec.status === 'draft') {
    await db.records.put({ ...rec, updated_utc: utcIso(), updated_local: dhakaIso() });
  } else {
    await db.drafts.put({ record_id: rec.record_id, rec, saved_utc: utcIso() });
  }
}

/** Final save: validates elsewhere; records history for already-saved records. */
export async function commitRecord(rec: Rec, surveyor: string): Promise<Rec> {
  const now = new Date();
  const old = await db.records.get(rec.record_id);
  let history = rec.history ?? [];
  if (old && old.status === 'saved') {
    history = [...(old.history ?? []), ...diffRecords(old, rec, surveyor)];
  }
  const saved: Rec = { ...rec, status: 'saved', history, updated_utc: utcIso(now), updated_local: dhakaIso(now) };
  await db.transaction('rw', db.records, db.drafts, async () => {
    await db.records.put(saved);
    await db.drafts.delete(rec.record_id);
  });
  return saved;
}

export async function voidRecord(record_id: string, reason: string, surveyor: string) {
  const old = await db.records.get(record_id);
  if (!old) return;
  const now = new Date();
  const h: HistEntry = { time_utc: utcIso(now), time_local: dhakaIso(now), surveyor, field: 'void', old: false, new: true };
  const h2: HistEntry = { ...h, field: 'void_reason', old: old.void_reason, new: reason };
  await db.records.put({ ...old, void: true, void_reason: reason, history: [...old.history, h, h2], updated_utc: utcIso(now), updated_local: dhakaIso(now) });
  await db.drafts.delete(record_id);
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}
