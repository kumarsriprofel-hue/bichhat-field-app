import type { Field, FormDef, Rec } from '../types';

export interface ColDef {
  col: string;
  desc: string;
  unit: string;
  allowed: string;
  method: string;
}

/** Columns present in every form sheet. */
export const BASE_COLS: ColDef[] = [
  { col: 'record_id', desc: 'Unique record ID <FORM>-<DEVICE>-<YYYYMMDD>-<NNN>', unit: '', allowed: 'text', method: 'Assigned by the app at creation (date in Asia/Dhaka)' },
  { col: 'form', desc: 'Form code', unit: '', allowed: 'SESSION, BM, CREST, BREACH, FLOOD, DEPTH, INT, BUND, SOIL, INV, WL', method: 'App' },
  { col: 'device_id', desc: 'Phone that created the record', unit: '', allowed: 'text (e.g. P1)', method: 'Set once per phone in Settings' },
  { col: 'surveyor', desc: 'Surveyor who created the record', unit: '', allowed: 'team list', method: 'Picked from the team list in Settings' },
  { col: 'session_id', desc: 'record_id of the survey session (S5_Sessions) active when the record was created', unit: '', allowed: 'text', method: 'App' },
  { col: 'created_local', desc: 'Creation time, Asia/Dhaka (UTC+06:00), ISO 8601', unit: '', allowed: 'datetime', method: 'Phone clock' },
  { col: 'created_utc', desc: 'Creation time, UTC, ISO 8601', unit: '', allowed: 'datetime', method: 'Phone clock' },
  { col: 'updated_local', desc: 'Last edit time, Asia/Dhaka (UTC+06:00)', unit: '', allowed: 'datetime', method: 'Phone clock' },
  { col: 'updated_utc', desc: 'Last edit time, UTC', unit: '', allowed: 'datetime', method: 'Phone clock' },
  { col: 'n_edits', desc: 'Number of field changes after the first save (full log in Edit_Log)', unit: 'count', allowed: '≥ 0', method: 'App edit history' },
  { col: 'lat', desc: 'Latitude, WGS 84 (EPSG:4326)', unit: '°', allowed: '21.65–22.70 (study area)', method: 'Phone GNSS (single fix or average, see gps_avg_n)' },
  { col: 'lon', desc: 'Longitude, WGS 84 (EPSG:4326)', unit: '°', allowed: '88.95–89.45 (study area)', method: 'Phone GNSS' },
  { col: 'gps_acc_m', desc: 'Horizontal accuracy reported by the phone (68 % radius); for averaged fixes the median of the reported values', unit: 'm', allowed: '> 0', method: 'Geolocation API coords.accuracy' },
  { col: 'gps_alt_m', desc: 'GPS altitude (ellipsoidal or geoid, device dependent). UNRELIABLE — never used as elevation', unit: 'm', allowed: 'any', method: 'Geolocation API coords.altitude' },
  { col: 'gps_fix_time_utc', desc: 'Time of the (last) GNSS fix, UTC', unit: '', allowed: 'datetime', method: 'Geolocation API timestamp' },
  { col: 'gps_avg_n', desc: 'Number of fixes averaged (1 = single fix)', unit: 'count', allowed: '≥ 1', method: 'Arithmetic mean of fixes over ~30 s' },
  { col: 'gps_spread_m', desc: 'RMS distance of averaged fixes from their mean', unit: 'm', allowed: '≥ 0', method: 'App' },
  { col: 'gps_override_reason', desc: 'Reason typed when accuracy exceeded the threshold', unit: '', allowed: 'text', method: 'Surveyor' },
  { col: 'utm45_e', desc: 'Easting, UTM zone 45N (EPSG:32645)', unit: 'm', allowed: 'number', method: 'Transformed from lat/lon with proj4' },
  { col: 'utm45_n', desc: 'Northing, UTM zone 45N (EPSG:32645)', unit: 'm', allowed: 'number', method: 'Transformed from lat/lon with proj4' },
  { col: 'nearest_seg_id', desc: 'Nearest embankment reach (segment centre point) in segments_susceptibility', unit: '', allowed: 'seg_id', method: 'Minimum great-circle distance to the 885 reach centre points' },
  { col: 'nearest_seg_dist_m', desc: 'Distance to the nearest reach centre point', unit: 'm', allowed: '≥ 0', method: 'Great-circle distance' },
  { col: 'nearest_inv_id', desc: 'Nearest record in Breach_Inventory_Satkhira_v2 (records with coordinates only)', unit: '', allowed: 'B01–B45', method: 'Minimum great-circle distance' },
  { col: 'nearest_inv_dist_m', desc: 'Distance to the nearest inventory record', unit: 'm', allowed: '≥ 0', method: 'Great-circle distance' },
  { col: 'dist_bichhat_km', desc: 'Distance from the Bichhat breach (22.4134311 N, 89.2151655 E)', unit: 'km', allowed: '≥ 0', method: 'Great-circle distance' },
  { col: 'n_photos', desc: 'Number of photos exported for this record (see photo_manifest.csv)', unit: 'count', allowed: '≥ 0', method: 'App' },
  { col: 'quality_flag', desc: 'Surveyor’s quality flag', unit: '', allowed: 'good | check | doubtful', method: 'Surveyor' },
  { col: 'quality_reason', desc: 'Reason for a check or doubtful flag', unit: '', allowed: 'text', method: 'Surveyor' },
  { col: 'notes', desc: 'Free-text notes', unit: '', allowed: 'text', method: 'Surveyor' },
];

export function fieldAllowed(f: Field): string {
  if (f.options) return f.options.map((o) => `${o.v} (${o.l.en})`).join(' | ') + (f.type === 'multi' ? ' — multiple, separated by "; "' : '');
  switch (f.type) {
    case 'yesno':
      return 'yes | no';
    case 'number':
    case 'int':
      return f.min != null || f.max != null ? `usual range ${f.min ?? '−∞'} to ${f.max ?? '∞'} (values outside were confirmed by the surveyor)` : 'number';
    case 'date':
      return 'YYYY-MM-DD';
    case 'time':
      return 'HH:MM (UTC+06:00)';
    case 'team':
      return 'team members, separated by "; "';
    case 'computed':
      return 'computed';
    default:
      return 'text';
  }
}

export function formColumns(form: FormDef, opts: { anonymise: boolean }): { fields: Field[]; cols: ColDef[] } {
  const fields = form.fields.filter((f) => !f.noColumn && !(opts.anonymise && f.identifying));
  const cols = fields.map((f) => ({ col: f.key, desc: f.desc, unit: f.unit ?? '', allowed: fieldAllowed(f), method: f.method ?? (f.type === 'computed' ? 'Computed by the app' : 'Field entry') }));
  return { fields, cols };
}

export function baseRow(r: Rec, nPhotos: number, opts: { anonymise: boolean; exactInterviewLocations: boolean }): Record<string, any> {
  const coarse = r.form === 'INT' && opts.anonymise && !opts.exactInterviewLocations;
  const rd = (v: number | null | undefined, d: number) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
  const g = r.gps;
  return {
    record_id: r.record_id,
    form: r.form,
    device_id: r.device_id,
    surveyor: r.surveyor,
    session_id: r.session_id,
    created_local: r.created_local,
    created_utc: r.created_utc,
    updated_local: r.updated_local,
    updated_utc: r.updated_utc,
    n_edits: r.history.length,
    lat: coarse ? rd(g?.lat, 3) : g?.lat ?? null,
    lon: coarse ? rd(g?.lon, 3) : g?.lon ?? null,
    gps_acc_m: g?.acc_m ?? null,
    gps_alt_m: coarse ? null : g?.alt_m ?? null,
    gps_fix_time_utc: g?.fix_time_utc ?? null,
    gps_avg_n: g?.avg_n ?? null,
    gps_spread_m: g?.spread_m ?? null,
    gps_override_reason: g?.override_reason || null,
    utm45_e: coarse ? rd(g?.utm_e, -2) : g?.utm_e ?? null,
    utm45_n: coarse ? rd(g?.utm_n, -2) : g?.utm_n ?? null,
    nearest_seg_id: r.ref?.nearest_seg_id ?? null,
    nearest_seg_dist_m: r.ref?.nearest_seg_dist_m ?? null,
    nearest_inv_id: r.ref?.nearest_inv_id ?? null,
    nearest_inv_dist_m: r.ref?.nearest_inv_dist_m ?? null,
    dist_bichhat_km: r.ref ? Math.round(r.ref.dist_bichhat_m) / 1000 : null,
    n_photos: nPhotos,
    quality_flag: r.quality_flag,
    quality_reason: r.quality_reason || null,
    notes: r.form === 'INT' && opts.anonymise ? null : r.notes || null,
  };
}

export function cellValue(v: any): any {
  if (v == null || v === '') return null;
  if (Array.isArray(v)) return v.join('; ');
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}
