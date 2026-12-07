export type Lang = 'en' | 'bn';
export interface L {
  en: string;
  bn: string;
}

export type FormCode = 'SESSION' | 'BM' | 'CREST' | 'BREACH' | 'FLOOD' | 'DEPTH' | 'INT' | 'BUND' | 'SOIL' | 'INV' | 'WL';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'int'
  | 'select'
  | 'multi'
  | 'date'
  | 'time'
  | 'yesno'
  | 'computed'
  // special widgets
  | 'levels'
  | 'rtk'
  | 'track'
  | 'points'
  | 'inventory'
  | 'benchmark'
  | 'profile'
  | 'team'
  | 'consent';

export interface Option {
  v: string;
  l: L;
}

export type Data = Record<string, any>;

export interface Field {
  key: string;
  label: L;
  type: FieldType;
  unit?: string;
  required?: boolean;
  /** soft range: values outside ask for confirmation */
  min?: number;
  max?: number;
  step?: number;
  options?: Option[];
  help?: L;
  /** data dictionary: description */
  desc: string;
  /** data dictionary: how measured / computed */
  method?: string;
  section?: L;
  showIf?: (d: Data) => boolean;
  compute?: (d: Data, ctx: ComputeCtx) => any;
  /** interview free text that may identify people: excluded from anonymised export */
  identifying?: boolean;
  /** not exported as a column (widget data exported elsewhere) */
  noColumn?: boolean;
  /** default value for new records */
  default?: any;
}

export interface FormDef {
  code: FormCode;
  sheet: string;
  title: L;
  short: L;
  color: string;
  icon: string;
  gps: 'required' | 'optional';
  /** fixed photo view types offered for this form */
  photoKinds?: Option[];
  fields: Field[];
}

export interface GpsData {
  lat: number;
  lon: number;
  acc_m: number;
  alt_m: number | null;
  fix_time_utc: string;
  avg_n: number;
  spread_m: number | null;
  override_reason: string;
  utm_e: number;
  utm_n: number;
}

export interface RefData {
  nearest_seg_id: string | null;
  nearest_seg_dist_m: number | null;
  nearest_inv_id: string | null;
  nearest_inv_dist_m: number | null;
  dist_bichhat_m: number;
}

export interface HistEntry {
  time_utc: string;
  time_local: string;
  surveyor: string;
  field: string;
  old: any;
  new: any;
}

export type QualityFlag = 'good' | 'check' | 'doubtful';

export interface Rec {
  record_id: string;
  form: FormCode;
  device_id: string;
  surveyor: string;
  session_id: string | null;
  created_utc: string;
  created_local: string;
  updated_utc: string;
  updated_local: string;
  local_date: string;
  status: 'draft' | 'saved';
  void: boolean;
  void_reason: string;
  demo: boolean;
  gps: GpsData | null;
  ref: RefData | null;
  quality_flag: QualityFlag;
  quality_reason: string;
  notes: string;
  data: Data;
  history: HistEntry[];
}

export interface Photo {
  photo_id: string;
  record_id: string;
  n: number;
  kind: string;
  caption: string;
  time_utc: string;
  time_local: string;
  lat: number | null;
  lon: number | null;
  acc_m: number | null;
  bearing_deg: number | null;
  mime: string;
  original_name: string;
  original: Blob;
  thumb: Blob;
  demo: boolean;
}

export interface Audio {
  audio_id: string;
  record_id: string;
  n: number;
  time_utc: string;
  time_local: string;
  duration_s: number;
  mime: string;
  blob: Blob;
  demo: boolean;
}

export interface Contact {
  code: string;
  name: string;
  phone: string;
  village: string;
  note: string;
}

export interface ComputeCtx {
  gps: GpsData | null;
  /** SW26 daily max/min by date (YYYY-MM-DD), m MSL */
  sw26?: Record<string, { max: number; min: number }>;
}
