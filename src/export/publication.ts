import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { db, getSettings } from '../db';
import { FORMS, FORM_BY_CODE } from '../forms';
import { reduceLevels } from '../lib/calc';
import { BICHHAT, DESIGN_CREST_MSL, FAILURE_LEVEL_MSL, PWD_MSL_OFFSET_M, SW26_MAX_MSL, BIGHA_M2_STANDARD } from '../lib/constants';
import { sectionPoints, LevelsData, RtkRow } from '../lib/section';
import { toMsl } from '../lib/calc';
import { fromUtm45 } from '../lib/geo';
import type { Photo, Rec } from '../types';
import { BASE_COLS, baseRow, cellValue, ColDef, formColumns } from './columns';
import { buildMethods } from './methods';
import { extFor, sha256Hex, stamp, toCsv } from './util';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

export interface ExportOptions {
  includeFreeText: boolean;
  exactInterviewLocations: boolean;
}

interface Table {
  sheet: string;
  title: string;
  cols: ColDef[];
  rows: Record<string, any>[];
}

const CREST_POINT_COLS: ColDef[] = [
  { col: 'record_id', desc: 'Cross-section record (S7_CrestSurvey)', unit: '', allowed: 'text', method: '' },
  { col: 'method', desc: 'Survey method', unit: '', allowed: 'AUTO_LEVEL | RTK', method: '' },
  { col: 'seq', desc: 'Order of the reading / point in the field book', unit: '', allowed: '1…n', method: '' },
  { col: 'code', desc: 'Point code', unit: '', allowed: 'RS_TOE | RS_SLOPE | RS_CREST_EDGE | CREST_CL | LS_CREST_EDGE | LS_SLOPE | LS_TOE | GROUND_LS | BM | CP | OTHER', method: 'Surveyor' },
  { col: 'bs_m', desc: 'Backsight staff reading', unit: 'm', allowed: 'number', method: 'Auto level' },
  { col: 'is_m', desc: 'Intermediate sight staff reading', unit: 'm', allowed: 'number', method: 'Auto level' },
  { col: 'fs_m', desc: 'Foresight staff reading', unit: 'm', allowed: 'number', method: 'Auto level' },
  { col: 'hi_m', desc: 'Height of instrument (in the benchmark datum)', unit: 'm', allowed: 'number', method: 'HI = RL + BS' },
  { col: 'rl_m', desc: 'Reduced level in the benchmark datum', unit: 'm', allowed: 'number', method: 'RL = HI − IS (or FS)' },
  { col: 'level_datum', desc: 'Datum of hi_m and rl_m (benchmark datum)', unit: '', allowed: 'MSL | PWD', method: '' },
  { col: 'easting_m', desc: 'RTK easting, UTM 45N (EPSG:32645)', unit: 'm', allowed: 'number', method: 'RTK GNSS' },
  { col: 'northing_m', desc: 'RTK northing, UTM 45N', unit: 'm', allowed: 'number', method: 'RTK GNSS' },
  { col: 'rtk_elev_m', desc: 'RTK elevation as recorded', unit: 'm', allowed: 'number', method: 'RTK GNSS' },
  { col: 'rtk_datum', desc: 'Datum of rtk_elev_m', unit: '', allowed: 'MSL | PWD', method: '' },
  { col: 'rtk_fix', desc: 'RTK solution status', unit: '', allowed: 'fixed | float', method: 'RTK controller' },
  { col: 'offset_m', desc: 'Horizontal distance along the section', unit: 'm', allowed: 'number', method: 'Tape (auto level) or projection onto first–last point line (RTK, if not entered)' },
  { col: 'elev_msl', desc: 'Point elevation', unit: 'm MSL', allowed: 'number', method: `Converted with MSL = PWD − ${PWD_MSL_OFFSET_M} m` },
];

const PHOTO_COLS = ['photo_id', 'record_id', 'file', 'n', 'kind', 'time_local', 'time_utc', 'lat', 'lon', 'acc_m', 'bearing_deg', 'caption'];

function crestPointRows(r: Rec): Record<string, any>[] {
  const d = r.data;
  if (d.method === 'AUTO_LEVEL' && d.levels) {
    const lv = d.levels as LevelsData;
    const res = lv.bm_rl != null ? reduceLevels(lv.rows, lv.bm_rl) : null;
    return lv.rows.map((row, i) => {
      const rl = res?.rows[i]?.rl ?? null;
      return {
        record_id: r.record_id,
        method: 'AUTO_LEVEL',
        seq: i + 1,
        code: row.code,
        bs_m: row.bs ?? null,
        is_m: row.is ?? null,
        fs_m: row.fs ?? null,
        hi_m: res?.rows[i]?.hi ?? null,
        rl_m: rl,
        level_datum: lv.bm_datum ?? 'MSL',
        offset_m: row.offset ?? null,
        elev_msl: rl == null ? null : toMsl(rl, lv.bm_datum ?? 'MSL'),
      };
    });
  }
  if (d.method === 'RTK' && d.rtk) {
    const pts = sectionPoints(d);
    const nonBm = (d.rtk as RtkRow[]).filter((x) => x.code !== 'BM' && x.code !== 'CP');
    return (d.rtk as RtkRow[]).map((row, i) => {
      const j = nonBm.indexOf(row);
      return {
        record_id: r.record_id,
        method: 'RTK',
        seq: i + 1,
        code: row.code,
        easting_m: row.e,
        northing_m: row.n,
        rtk_elev_m: row.z,
        rtk_datum: row.datum,
        rtk_fix: row.fix || null,
        offset_m: j >= 0 ? pts[j]?.offset ?? null : row.offset ?? null,
        elev_msl: row.z == null ? null : toMsl(row.z, row.datum),
      };
    });
  }
  return [];
}

function kmlEsc(s: any) {
  return String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
}
function kmlPlacemark(name: string, props: Record<string, any>, geom: string) {
  const ext = Object.entries(props)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `<Data name="${kmlEsc(k)}"><value>${kmlEsc(v)}</value></Data>`)
    .join('');
  return `<Placemark><name>${kmlEsc(name)}</name><ExtendedData>${ext}</ExtendedData>${geom}</Placemark>`;
}
function kmlGeom(g: any): string {
  const c = (p: number[]) => `${p[0]},${p[1]}${p.length > 2 ? `,${p[2]}` : ''}`;
  if (g.type === 'Point') return `<Point><coordinates>${c(g.coordinates)}</coordinates></Point>`;
  if (g.type === 'LineString') return `<LineString><tessellate>1</tessellate><coordinates>${g.coordinates.map(c).join(' ')}</coordinates></LineString>`;
  if (g.type === 'Polygon') return `<Polygon><outerBoundaryIs><LinearRing><coordinates>${g.coordinates[0].map(c).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
  return '';
}

export async function buildPublicationExport(opts: ExportOptions, onStep?: (s: string) => void) {
  const s = await getSettings();
  const anonymise = !opts.includeFreeText;
  const all = await db.records.toArray();
  const excluded = {
    demo: all.filter((r) => r.demo).length,
    draft: all.filter((r) => !r.demo && r.status === 'draft' && !r.void).length,
    void: all.filter((r) => !r.demo && r.void).length,
  };
  const recs = all.filter((r) => !r.demo && r.status === 'saved' && !r.void).sort((a, b) => a.record_id.localeCompare(b.record_id));
  const recIds = new Set(recs.map((r) => r.record_id));
  const intIds = new Set(recs.filter((r) => r.form === 'INT').map((r) => r.record_id));
  let photos: Photo[] = (await db.photos.toArray()).filter((p) => !p.demo && recIds.has(p.record_id));
  if (anonymise) photos = photos.filter((p) => !intIds.has(p.record_id)); // interview photos may show people
  photos.sort((a, b) => a.record_id.localeCompare(b.record_id) || a.n - b.n);
  const photoCount: Record<string, number> = {};
  const photoFile = new Map<string, string>();
  for (const p of photos) {
    photoCount[p.record_id] = (photoCount[p.record_id] ?? 0) + 1;
    photoFile.set(p.photo_id, `photos/${p.record_id}_${photoCount[p.record_id]}.${extFor(p.mime, 'jpg')}`);
  }

  onStep?.('tables');
  const tables: Table[] = [];
  const rowsByRecord = new Map<string, Record<string, any>>();
  for (const form of FORMS) {
    const { fields, cols } = formColumns(form, { anonymise });
    const rows = recs
      .filter((r) => r.form === form.code)
      .map((r) => {
        const row = baseRow(r, photoCount[r.record_id] ?? 0, { anonymise, exactInterviewLocations: opts.exactInterviewLocations });
        const consentNo = r.form === 'INT' && r.data.consent_given !== 'yes';
        for (const f of fields) row[f.key] = consentNo && f.key !== 'consent_given' ? null : cellValue(r.data[f.key]);
        rowsByRecord.set(r.record_id, row);
        return row;
      });
    tables.push({ sheet: form.sheet, title: form.title.en, cols: [...BASE_COLS, ...cols], rows });
    if (form.code === 'CREST') {
      tables.push({ sheet: 'S7a_CrestPoints', title: 'Cross-section points and levelling readings', cols: CREST_POINT_COLS, rows: recs.filter((r) => r.form === 'CREST').flatMap(crestPointRows) });
    }
  }
  // Sheet order as in the paper: S5…S14, then extra sheets
  const order = ['S5_Sessions', 'S6_Benchmarks', 'S7_CrestSurvey', 'S7a_CrestPoints', 'S8_Breach', 'S9_FloodDepth', 'S10_Interviews', 'S11_Bunds', 'S12_Soil', 'S13_InventoryVerification', 'S14_WaterLevel', 'S15_FloodBoundary'];
  tables.sort((a, b) => order.indexOf(a.sheet) - order.indexOf(b.sheet));

  // Edit log (identifying interview fields removed when anonymised)
  const identifying = new Set(FORM_BY_CODE.INT.fields.filter((f) => f.identifying).map((f) => `data.${f.key}`));
  identifying.add('notes');
  const editRows = recs.flatMap((r) =>
    r.history
      .filter((h) => !(anonymise && r.form === 'INT' && identifying.has(h.field)))
      .filter((h) => !(anonymise && r.form === 'INT' && !opts.exactInterviewLocations && h.field === 'gps'))
      .map((h) => ({ record_id: r.record_id, time_local: h.time_local, time_utc: h.time_utc, surveyor: h.surveyor, field: h.field, old_value: cellValue(h.old), new_value: cellValue(h.new) })),
  );
  const EDIT_COLS: ColDef[] = [
    { col: 'record_id', desc: 'Record edited', unit: '', allowed: 'text', method: '' },
    { col: 'time_local', desc: 'Time of the edit, Asia/Dhaka', unit: '', allowed: 'datetime', method: 'Phone clock' },
    { col: 'time_utc', desc: 'Time of the edit, UTC', unit: '', allowed: 'datetime', method: 'Phone clock' },
    { col: 'surveyor', desc: 'Who made the edit', unit: '', allowed: 'team list', method: '' },
    { col: 'field', desc: 'Field changed (data.<column> for form fields)', unit: '', allowed: 'text', method: '' },
    { col: 'old_value', desc: 'Value before the edit (JSON for structured values)', unit: '', allowed: 'any', method: '' },
    { col: 'new_value', desc: 'Value after the edit', unit: '', allowed: 'any', method: '' },
  ];
  tables.push({ sheet: 'Edit_Log', title: 'Edit history of saved records', cols: EDIT_COLS, rows: editRows });

  // crest_summary
  const crestSummary = recs
    .filter((r) => r.form === 'CREST')
    .map((r) => ({
      record_id: r.record_id,
      section_id: r.data.section_id ?? null,
      chainage_km: r.data.chainage_km ?? null,
      lat: r.gps?.lat ?? null,
      lon: r.gps?.lon ?? null,
      nearest_seg_id: r.ref?.nearest_seg_id ?? null,
      dist_bichhat_km: r.ref ? Math.round(r.ref.dist_bichhat_m) / 1000 : null,
      method: r.data.method,
      crest_elev_msl: r.data.crest_elev_msl ?? null,
      crest_elev_pwd: r.data.crest_elev_pwd ?? null,
      crest_vs_design_m: r.data.crest_vs_design_m ?? null,
      crest_width_m: r.data.crest_width_m ?? null,
      rs_slope_1_in: r.data.rs_slope_1_in ?? null,
      ls_slope_1_in: r.data.ls_slope_1_in ?? null,
      height_above_land_m: r.data.height_above_land_m ?? null,
      fb_261_m: r.data.fb_261_m ?? null,
      fb_286_m: r.data.fb_286_m ?? null,
      level_check_ok: r.data.level_check_ok ?? null,
      quality_flag: r.quality_flag,
    }));
  const crestCols = Object.keys(crestSummary[0] ?? { record_id: 0, section_id: 0, chainage_km: 0, lat: 0, lon: 0, nearest_seg_id: 0, dist_bichhat_km: 0, method: 0, crest_elev_msl: 0, crest_elev_pwd: 0, crest_vs_design_m: 0, crest_width_m: 0, rs_slope_1_in: 0, ls_slope_1_in: 0, height_above_land_m: 0, fb_261_m: 0, fb_286_m: 0, level_check_ok: 0, quality_flag: 0 });

  // Data dictionary
  const dict = tables.flatMap((t) => t.cols.map((c) => ({ sheet: t.sheet, column: c.col, description: c.desc, unit: c.unit, allowed_values: c.allowed, measured_or_computed: c.method })));
  dict.push(
    ...['photo_id', 'record_id', 'file', 'n', 'kind', 'time_local', 'time_utc', 'lat', 'lon', 'acc_m', 'bearing_deg', 'caption'].map((c) => ({
      sheet: 'photo_manifest.csv',
      column: c,
      description:
        {
          photo_id: 'Unique photo ID',
          record_id: 'Record the photo belongs to',
          file: 'File name in photos/',
          n: 'Photo number within the record',
          kind: 'View type (e.g. river_side, land_side, along_crest, document)',
          time_local: 'Capture time, Asia/Dhaka',
          time_utc: 'Capture time, UTC',
          lat: 'Latitude at capture, WGS 84',
          lon: 'Longitude at capture, WGS 84',
          acc_m: 'GPS accuracy at capture',
          bearing_deg: 'Device heading at capture (orientation sensor, approximate; blank if unavailable)',
          caption: 'Caption typed by the surveyor',
        }[c] ?? '',
      unit: { lat: '°', lon: '°', acc_m: 'm', bearing_deg: '° from north' }[c] ?? '',
      allowed_values: '',
      measured_or_computed: c === 'bearing_deg' ? 'DeviceOrientation API' : 'App',
    })),
  );

  const nowIso = new Date().toISOString();
  const counts = Object.fromEntries(FORMS.map((f) => [f.code, recs.filter((r) => r.form === f.code).length]));
  const readme: string[][] = [
    ['Bichhat embankment-failure field survey — supplementary data'],
    [''],
    ['Study area', 'Assasuni and Shyamnagar upazilas, Satkhira, Bangladesh (21.65–22.70 N, 88.95–89.45 E)'],
    ['Focus event', `Bichhat embankment breach, 31 March 2025, Kholpetua River, polder 7/2 (${BICHHAT.lat} N, ${BICHHAT.lon} E)`],
    ['Exported', nowIso],
    ['App version', APP_VERSION],
    ['Coordinate reference', 'WGS 84 (EPSG:4326) for lat/lon; UTM zone 45N (EPSG:32645) for easting/northing'],
    ['Vertical datum', `Elevations in m MSL. Conversion used: MSL = PWD − ${PWD_MSL_OFFSET_M} m. GPS altitude from phones is reported but never used as elevation.`],
    ['Reference levels', `Design crest ${DESIGN_CREST_MSL} m MSL (4.27 m PWD); Bichhat failure level ${FAILURE_LEVEL_MSL} m MSL (SW26, 31 Mar 2025); SW26 maximum 2022–2025 ${SW26_MAX_MSL} m MSL`],
    ['Units', `SI: m, m², km², h, d (days), %, kPa, kg/m³, degrees. Areas reported in bigha are converted with the local bigha size recorded per interview (standard 1 bigha = ${BIGHA_M2_STANDARD} m²).`],
    ['Times', 'Local times are Asia/Dhaka (UTC+06:00); UTC times are given alongside.'],
    ['Record IDs', '<FORM>-<DEVICE>-<YYYYMMDD>-<NNN>'],
    ['Included', 'Saved, non-void, non-demo records only. Voided records, unsaved drafts and demo data are excluded (counts in export_log.txt).'],
    ['Anonymisation', anonymise ? 'Interview free text, interview notes, interview photos and interview audio are excluded. ' + (opts.exactInterviewLocations ? 'Exact interview locations are included.' : 'Interview locations rounded to 0.001° (~100 m) and UTM to 100 m.') : 'Interview free text INCLUDED (export made with "include free text").'],
    ['Never exported', 'Respondent names, phone numbers and the private contact list; audio recordings.'],
    [''],
    ['Sheet / file', 'Content', 'Records'],
    ...tables.map((t) => [t.sheet, t.title, String(t.rows.length)]),
    ['Data_Dictionary', 'Every column: description, unit, allowed values, how measured or computed', ''],
    ['csv/*.csv', 'The same tables as UTF-8 CSV', ''],
    ['field_points.geojson', 'All records with a GPS position (points), breach-end traces and bund lines (lines)', ''],
    ['flood_boundary.geojson', 'Flood boundary tracks (LineString, or Polygon when closed) and single boundary points', ''],
    ['crest_profiles.geojson', 'Cross-section points with elevation (m MSL) and section lines', ''],
    ['field_data.kml', 'All of the above for Google Earth', ''],
    ['photos/, photo_manifest.csv', 'Original photos renamed <record_id>_<n> and their metadata', String(photos.length)],
    ['crest_summary.csv', 'Per cross-section: crest elevation, width, slopes, freeboard vs 2.61 and 2.86 m MSL', String(crestSummary.length)],
    ['METHODS_FIELD.md', 'Methods text generated from the stored session data', ''],
    ['checksums.txt, export_log.txt', 'SHA-256 of every file; export details', ''],
  ];

  // ---- Workbook
  onStep?.('xlsx');
  const wb = XLSX.utils.book_new();
  const readmeWs = XLSX.utils.aoa_to_sheet(readme);
  readmeWs['!cols'] = [{ wch: 30 }, { wch: 110 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, readmeWs, 'README');
  const dictWs = XLSX.utils.json_to_sheet(dict, { header: ['sheet', 'column', 'description', 'unit', 'allowed_values', 'measured_or_computed'] });
  dictWs['!cols'] = [{ wch: 24 }, { wch: 24 }, { wch: 70 }, { wch: 12 }, { wch: 60 }, { wch: 50 }];
  XLSX.utils.book_append_sheet(wb, dictWs, 'Data_Dictionary');
  for (const t of tables) {
    const header = t.cols.map((c) => c.col);
    const ws = XLSX.utils.json_to_sheet(t.rows, { header });
    ws['!cols'] = header.map((h) => ({ wch: Math.min(40, Math.max(10, h.length + 2)) }));
    ws['!freeze'] = { xSplit: 1, ySplit: 1 } as any;
    XLSX.utils.book_append_sheet(wb, ws, t.sheet.slice(0, 31));
  }
  const xlsxBuf: ArrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });

  // ---- GeoJSON
  onStep?.('geojson');
  const pt = (lat: number, lon: number) => ({ type: 'Point', coordinates: [lon, lat] });
  const fieldFeatures: any[] = [];
  for (const r of recs) {
    const row = rowsByRecord.get(r.record_id)!;
    if (row.lat != null) fieldFeatures.push({ type: 'Feature', geometry: pt(row.lat, row.lon), properties: { ...row, feature_type: 'record' } });
    if (r.form === 'INT' && anonymise && !opts.exactInterviewLocations) continue;
    for (const [key, ft] of [
      ['end_a', 'breach_end_a'],
      ['end_b', 'breach_end_b'],
      ['line', 'bund_line'],
    ] as const) {
      const p = r.data[key];
      if (Array.isArray(p) && p.length >= 2) fieldFeatures.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: p.map((q: any) => [q.lon, q.lat]) }, properties: { record_id: r.record_id, form: r.form, feature_type: ft, n_points: p.length } });
      else if (Array.isArray(p) && p.length === 1) fieldFeatures.push({ type: 'Feature', geometry: pt(p[0].lat, p[0].lon), properties: { record_id: r.record_id, form: r.form, feature_type: ft, n_points: 1 } });
    }
  }
  const floodFeatures: any[] = [];
  for (const r of recs.filter((x) => x.form === 'FLOOD')) {
    const row = rowsByRecord.get(r.record_id)!;
    const p = r.data.track?.points ?? [];
    if (r.data.kind === 'TRACK' && p.length >= 2) {
      const coords = p.map((q: any) => [q.lon, q.lat]);
      const geom = r.data.track.closed && p.length >= 3 ? { type: 'Polygon', coordinates: [[...coords, coords[0]]] } : { type: 'LineString', coordinates: coords };
      floodFeatures.push({ type: 'Feature', geometry: geom, properties: row });
    } else if (row.lat != null) floodFeatures.push({ type: 'Feature', geometry: pt(row.lat, row.lon), properties: row });
  }
  const crestFeatures: any[] = [];
  for (const r of recs.filter((x) => x.form === 'CREST')) {
    const row = rowsByRecord.get(r.record_id)!;
    const ptsRows = crestPointRows(r);
    const rtkPts = ptsRows.filter((q) => q.easting_m != null && q.northing_m != null);
    if (rtkPts.length) {
      const ll = rtkPts.map((q: Record<string, any>) => {
        const g = fromUtm45(q.easting_m, q.northing_m);
        return { ...q, lat: Math.round(g.lat * 1e7) / 1e7, lon: Math.round(g.lon * 1e7) / 1e7 } as Record<string, any>;
      });
      for (const q of ll) crestFeatures.push({ type: 'Feature', geometry: { type: 'Point', coordinates: q.elev_msl != null ? [q.lon, q.lat, q.elev_msl] : [q.lon, q.lat] }, properties: { ...q, feature_type: 'section_point' } });
      if (ll.length >= 2) crestFeatures.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: ll.map((q) => [q.lon, q.lat]) }, properties: { ...row, feature_type: 'section_line' } });
    } else if (row.lat != null) {
      // Auto-level sections: the record position stands for the section; point elevations are in the profile property.
      const prof = ptsRows.filter((q) => q.code !== 'BM' && q.code !== 'CP' && q.elev_msl != null).map((q) => `${q.code}:${q.offset_m ?? ''}:${q.elev_msl}`).join('; ');
      crestFeatures.push({ type: 'Feature', geometry: pt(row.lat, row.lon), properties: { ...row, feature_type: 'section_location', profile_code_offset_elev: prof || null } });
    }
  }
  const fc = (name: string, features: any[]) => JSON.stringify({ type: 'FeatureCollection', name, crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } }, features }, null, 1);

  // ---- KML
  const folder = (name: string, feats: any[]) =>
    `<Folder><name>${kmlEsc(name)}</name>${feats.map((f) => kmlPlacemark(f.properties.record_id ?? '', f.properties, kmlGeom(f.geometry))).join('')}</Folder>`;
  const kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Bichhat field survey</name>${folder('Field records', fieldFeatures)}${folder('Flood boundary', floodFeatures)}${folder('Crest profiles', crestFeatures)}</Document></kml>`;

  // ---- Photos
  onStep?.('photos');
  const manifest = photos.map((p) => ({
    photo_id: p.photo_id,
    record_id: p.record_id,
    file: photoFile.get(p.photo_id),
    n: photoFile.get(p.photo_id)!.match(/_(\d+)\.\w+$/)![1],
    kind: p.kind,
    time_local: p.time_local,
    time_utc: p.time_utc,
    lat: p.lat,
    lon: p.lon,
    acc_m: p.acc_m,
    bearing_deg: p.bearing_deg,
    caption: p.caption,
  }));

  // ---- Methods
  const methods = buildMethods(recs, s, { photos: photos.length, anonymise, exactInterviewLocations: opts.exactInterviewLocations });

  // ---- Export log
  const flagged = recs.filter((r) => r.quality_flag !== 'good');
  const exportLog = [
    `Bichhat field survey — export log`,
    `App version: ${APP_VERSION}`,
    `Export time (UTC): ${nowIso}`,
    `Exported from device: ${s.device_id || '(not set)'}`,
    `Options: include interview free text = ${opts.includeFreeText ? 'yes' : 'no'}; exact interview locations = ${opts.exactInterviewLocations || !anonymise ? 'yes' : 'no'}`,
    ``,
    `Records per form (saved, non-void, non-demo):`,
    ...FORMS.map((f) => `  ${f.code.padEnd(8)} ${f.sheet.padEnd(28)} ${counts[f.code]}`),
    `  Total: ${recs.length}`,
    `Photos exported: ${photos.length}`,
    ``,
    `Excluded: ${excluded.void} void, ${excluded.draft} unsaved drafts, ${excluded.demo} demo records`,
    ``,
    `Records flagged "check" or "doubtful" (${flagged.length}):`,
    ...(flagged.length ? flagged.map((r) => `  ${r.record_id}  ${r.quality_flag}  ${r.quality_reason}`) : ['  none']),
    ``,
    `Records with GPS accuracy above the threshold (override reason given):`,
    ...((o) => (o.length ? o : ['  none']))(recs.filter((r) => r.gps?.override_reason).map((r) => `  ${r.record_id}  ±${r.gps!.acc_m} m  ${r.gps!.override_reason}`)),
  ].join('\r\n');

  // ---- Zip
  onStep?.('zip');
  const zip = new JSZip();
  const files: [string, string | ArrayBuffer | Blob][] = [];
  files.push(['Field_Data_Supplementary.xlsx', xlsxBuf]);
  for (const t of tables) files.push([`csv/${t.sheet}.csv`, toCsv(t.cols.map((c) => c.col), t.rows)]);
  files.push(['csv/Data_Dictionary.csv', toCsv(['sheet', 'column', 'description', 'unit', 'allowed_values', 'measured_or_computed'], dict)]);
  files.push(['field_points.geojson', fc('field_points', fieldFeatures)]);
  files.push(['flood_boundary.geojson', fc('flood_boundary', floodFeatures)]);
  files.push(['crest_profiles.geojson', fc('crest_profiles', crestFeatures)]);
  files.push(['field_data.kml', kml]);
  files.push(['photo_manifest.csv', toCsv(PHOTO_COLS, manifest)]);
  files.push(['crest_summary.csv', toCsv(crestCols, crestSummary)]);
  files.push(['METHODS_FIELD.md', methods]);
  files.push(['export_log.txt', exportLog]);
  for (const p of photos) files.push([photoFile.get(p.photo_id)!, p.original]);

  const sums: string[] = [];
  for (const [name, content] of files) {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : new Uint8Array(content);
    sums.push(`${await sha256Hex(bytes)}  ${name}`);
    zip.file(name, bytes, { compression: name.startsWith('photos/') ? 'STORE' : 'DEFLATE' });
  }
  zip.file('checksums.txt', sums.join('\r\n') + '\r\n');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return { blob, name: `Bichhat_Field_Supplementary_${stamp()}.zip`, counts, total: recs.length, photos: photos.length, flagged: flagged.length, excluded };
}
