// Practice data. Every value here is INVENTED for training only. Demo records are stored with
// demo = true and device DEMO, shown with a DEMO label, and never included in the publication export.
import { commitRecord, createRecord, db, getSettings } from './db';
import { applyComputed, FORM_BY_CODE } from './forms';
import { makeGps } from './components/GpsPanel';
import { loadRefs, refDataFor } from './refs';
import type { FormCode } from './types';

const NOTE = 'DEMO DATA — invented for practice, not a real observation';

export async function loadDemoData() {
  const s = { ...(await getSettings()), demo_mode: true, surveyor: 'Demo surveyor' };
  const refs = await loadRefs();
  const now = Date.now();
  const at = (dLat: number, dLon: number, acc = 4) => makeGps({ lat: 22.4134311 + dLat, lon: 89.2151655 + dLon, accuracy: acc, altitude: 3 }, now);

  async function add(form: FormCode, data: Record<string, any>, gps: ReturnType<typeof at> | null, extra: Partial<{ quality_flag: 'good' | 'check' | 'doubtful'; quality_reason: string; session_id: string }> = {}) {
    const r = await createRecord(form, s, {});
    const d = applyComputed(FORM_BY_CODE[form], data, { gps, sw26: refs.sw26?.byDate });
    const saved = await commitRecord({ ...r, ...extra, data: d, gps, ref: gps ? refDataFor(refs, gps.lat, gps.lon) : null, notes: NOTE, surveyor: s.surveyor }, s.surveyor);
    return saved;
  }

  const sess = await add(
    'SESSION',
    {
      session_date: new Date().toISOString().slice(0, 10),
      team_members: ['Demo surveyor', 'Demo assistant'],
      start_time: '08:30',
      end_time: '16:00',
      weather: 'sunny',
      river_state: 'rising',
      hw_time_local: '11:40',
      level_model: 'DEMO auto level',
      handheld_gps_model: 'DEMO phone',
      tape: 'DEMO 30 m tape',
      staff: 'DEMO 5 m staff',
      bm_id: 'DEMO-BM1',
      bm_desc: 'Demo benchmark',
      bm_elev: 4.0,
      bm_datum: 'PWD',
    },
    at(0.0004, -0.0003),
  );
  s.active_session_id = sess.record_id;
  const sid = { session_id: sess.record_id };
  await add('BM', { bm_id: 'DEMO-BM1', description: 'Demo benchmark pillar (invented)', elev: 4.0, datum: 'PWD', elev_source: 'OTHER', elev_source_other: 'DEMO' }, at(0.0004, -0.0003), sid);

  const sections = [
    { d: [0.002, 0.001], bs: 1.42, is: [2.6, 1.6, 0.98, 0.95, 0.99, 1.7, 2.5], fs: 2.75 },
    { d: [-0.003, -0.0015], bs: 1.38, is: [2.9, 1.8, 1.25, 1.2, 1.27, 1.9, 2.7], fs: 2.95 },
    { d: [0.006, 0.003], bs: 1.5, is: [2.4, 1.4, 0.7, 0.66, 0.72, 1.5, 2.3], fs: 2.6 },
  ];
  const codes = ['RS_TOE', 'RS_SLOPE', 'RS_CREST_EDGE', 'CREST_CL', 'LS_CREST_EDGE', 'LS_SLOPE', 'LS_TOE'];
  const offsets = [0, 3.5, 6.5, 8.5, 10.5, 13, 15.5];
  for (const [i, x] of sections.entries()) {
    await add(
      'CREST',
      {
        section_id: `DEMO-XS${i + 1}`,
        river_side_dir: 'W',
        method: 'AUTO_LEVEL',
        levels: {
          bm_id: 'DEMO-BM1',
          bm_rl: 4.0,
          bm_datum: 'PWD',
          rows: [{ code: 'BM', bs: x.bs }, ...codes.map((c, j) => ({ code: c, is: x.is[j], offset: offsets[j] })), { code: 'GROUND_LS', fs: x.fs, offset: 20 }],
        },
        cracks: i === 1 ? 'yes' : 'no',
        crack_length_m: i === 1 ? 4.5 : null,
        crack_width_m: i === 1 ? 0.01 : null,
        crack_direction: i === 1 ? 'longitudinal' : null,
        slips: 'no',
        seepage: 'no',
        holes: 'yes',
        holes_kind: 'crab',
        toe_erosion: i === 2 ? 'yes' : 'no',
        bank_erosion_dist_m: 6 + i * 3,
        vegetation: 'sparse',
        recent_repair: 'no',
        crest_use: ['road'],
        soil_type: 'silty_clay',
      },
      at(x.d[0], x.d[1]),
      i === 1 ? { ...sid, quality_flag: 'check', quality_reason: 'DEMO: staff not vertical at one point' } : sid,
    );
  }
  await add(
    'BREACH',
    {
      breach_id: 'DEMO-BREACH',
      failure_date: '2025-03-31',
      top_width_m: 40,
      bottom_width_m: 25,
      scour_depth_m: 3,
      end_a: [
        { lat: 22.41335, lon: 89.21505, acc: 4, t: '' },
        { lat: 22.41338, lon: 89.2151, acc: 4, t: '' },
      ],
      end_b: [
        { lat: 22.41345, lon: 89.21535, acc: 4, t: '' },
        { lat: 22.41348, lon: 89.2154, acc: 4, t: '' },
      ],
      ring_dike: 'yes',
      closure_dike: 'unknown',
      repair_length_m: 120,
      repaired_by: ['community'],
    },
    at(0, 0),
    sid,
  );
  const ring = Array.from({ length: 24 }, (_, k) => {
    const a = (k / 24) * 2 * Math.PI;
    return { lat: 22.4 + 0.012 * Math.sin(a), lon: 89.235 + 0.016 * Math.cos(a), acc: 5, t: '' };
  });
  await add('FLOOD', { event: 'BICHHAT_2025', kind: 'TRACK', track_source: 'local_report', track: { points: ring, closed: true } }, null, sid);
  await add('DEPTH', { event: 'BICHHAT_2025', mark_type: 'wall_stain', mark_height_m: 0.85, ground_elev: 1.6, ground_datum: 'MSL', ground_elev_method: 'AUTO_LEVEL', land_use: 'homestead', identified_by: 'both', confidence: 'medium' }, at(-0.01, 0.015), sid);
  await add(
    'INT',
    {
      consent_given: 'yes',
      consent_audio: 'no',
      respondent_code: 'R-DEMO-001',
      role: 'farmer',
      breach_start_date: '2025-03-31',
      breach_start_time: '10:30',
      breach_mechanism: ['overflow'],
      water_arrival_time: '12:00',
      max_depth_m: 1.0,
      duration_days: 20,
      bigha_size_m2: 1338,
      bigha_confirmed: 'yes',
      gher_area_bigha: 3,
      ghers_washed_out: 1,
      houses_damaged: 0,
      warning_received: 'no',
      earlier_failures: 'unknown',
      perceived_causes: 'DEMO free text',
    },
    at(-0.012, 0.012, 8),
    sid,
  );
  await add('INV', { inventory_id: 'B01', inv_orig_lat: 22.3819883, inv_orig_lon: 89.2273064, position_action: 'corrected', evidence: ['local_confirmation'], location_quality: 'LOCAL_CONFIRMED' }, makeGps({ lat: 22.3825, lon: 89.2262, accuracy: 5, altitude: null }, now), sid);
  await add('WL', { gauge_id: 'DEMO-G1', gauge_type: 'temporary', obs_date: '2025-03-31', obs_time: '11:45', reading_m: 1.1, gauge_zero: 1.5, gauge_zero_datum: 'MSL', tide_phase: 'high' }, at(0.001, -0.002), sid);
  return sess.record_id;
}

export async function demoCount() {
  return db.records.where('device_id').equals('DEMO').count();
}

/** Demo records are the only records that can be removed, because they are not data. */
export async function clearDemoData() {
  const ids = await db.records.filter((r) => r.demo).primaryKeys();
  await db.transaction('rw', db.records, db.photos, db.audio, db.drafts, async () => {
    await db.records.bulkDelete(ids);
    await db.drafts.bulkDelete(ids);
    await db.photos.filter((p) => p.demo).delete();
    await db.audio.filter((a) => a.demo).delete();
  });
}
