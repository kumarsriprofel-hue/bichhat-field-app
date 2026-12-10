import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach } from 'vitest';
import { decideGate, Profile } from '../src/cloud/auth';
import { pendingCounts, photoPath, recordRow, recVersion, uploadable } from '../src/cloud/sync';
import { db } from '../src/db';
import type { Rec } from '../src/types';

const prof = (status: Profile['status'], id = 'u1'): Profile => ({ id, email: 'a@b.c', full_name: 'A', role: 'surveyor', status, device_id: null, note: '', created_at: '2026-01-01' });

describe('sign-in gate', () => {
  it('requires sign-in when there is no session and no remembered approval', () => {
    expect(decideGate({ uid: null, fetched: null, cached: null, online: true }).kind).toBe('login');
    expect(decideGate({ uid: null, fetched: null, cached: null, online: false }).kind).toBe('login');
  });
  it('lets only approved accounts in', () => {
    expect(decideGate({ uid: 'u1', fetched: prof('approved'), cached: null, online: true })).toMatchObject({ kind: 'ready', offline: false });
    expect(decideGate({ uid: 'u1', fetched: prof('pending'), cached: null, online: true }).kind).toBe('pending');
    expect(decideGate({ uid: 'u1', fetched: prof('blocked'), cached: null, online: true }).kind).toBe('blocked');
    expect(decideGate({ uid: 'u1', fetched: 'missing', cached: null, online: true }).kind).toBe('pending');
  });
  it('the database answer wins over the remembered one', () => {
    expect(decideGate({ uid: 'u1', fetched: prof('blocked'), cached: prof('approved'), online: true }).kind).toBe('blocked');
  });
  it('works offline after an approval was seen on this phone', () => {
    expect(decideGate({ uid: 'u1', fetched: 'error', cached: prof('approved'), online: false })).toMatchObject({ kind: 'ready', offline: true });
    expect(decideGate({ uid: null, fetched: null, cached: prof('approved'), online: false })).toMatchObject({ kind: 'ready', offline: true });
  });
  it('does not use another user’s remembered approval', () => {
    expect(decideGate({ uid: 'u2', fetched: 'error', cached: prof('approved', 'u1'), online: false }).kind).toBe('need_online');
  });
  it('a remembered pending or blocked account stays locked offline', () => {
    expect(decideGate({ uid: 'u1', fetched: 'error', cached: prof('pending'), online: false }).kind).toBe('pending');
    expect(decideGate({ uid: null, fetched: null, cached: prof('pending'), online: false }).kind).toBe('login');
  });
});

const rec = (id: string, p: Partial<Rec> = {}): Rec => ({
  record_id: id, form: 'CREST', device_id: 'P1', surveyor: 'A', session_id: null,
  created_utc: '2026-01-01T00:00:00Z', created_local: '', updated_utc: '2026-01-01T00:00:00Z', updated_local: '', local_date: '2026-01-01',
  status: 'saved', void: false, void_reason: '', demo: false,
  gps: { lat: 22.4, lon: 89.2, acc_m: 4, alt_m: null, fix_time_utc: '', avg_n: 1, spread_m: null, override_reason: '', utm_e: 0, utm_n: 0 },
  ref: null, quality_flag: 'good', quality_reason: '', notes: '', data: { a: 1 }, history: [], ...p,
});

describe('upload rules', () => {
  it('uploads saved real records only', () => {
    expect(uploadable(rec('x'))).toBe(true);
    expect(uploadable(rec('x', { demo: true }))).toBe(false);
    expect(uploadable(rec('x', { status: 'draft' }))).toBe(false);
    expect(uploadable(rec('x', { void: true }))).toBe(true);
  });
  it('version changes on edit and void', () => {
    const a = rec('x');
    expect(recVersion(rec('x', { void: true }))).not.toBe(recVersion(a));
    expect(recVersion(rec('x', { updated_utc: '2026-01-02T00:00:00Z' }))).not.toBe(recVersion(a));
  });
  it('row keeps the whole record and never sends an owner', () => {
    const r = recordRow(rec('x'));
    expect(r.rec.data).toEqual({ a: 1 });
    expect(r.lat).toBe(22.4);
    expect('owner' in r).toBe(false);
  });
  it('photo files go in the user’s own folder', () => {
    expect(photoPath('uid9', { record_id: 'R1', photo_id: 'p1', mime: 'image/jpeg' })).toBe('uid9/R1/p1.jpg');
  });
});

describe('pending count', () => {
  beforeEach(async () => {
    await db.records.clear();
    await db.sync.clear();
    await db.photos.clear();
  });
  it('counts records not yet uploaded or changed since', async () => {
    await db.records.bulkPut([rec('A'), rec('B'), rec('D', { demo: true }), rec('E', { status: 'draft' })]);
    expect((await pendingCounts()).records).toBe(2);
    await db.sync.put({ id: 'rec:A', key: recVersion(rec('A')), at: '' });
    expect((await pendingCounts()).records).toBe(1);
    await db.records.put(rec('A', { updated_utc: '2026-02-01T00:00:00Z' }));
    expect((await pendingCounts()).records).toBe(2);
  });
});
