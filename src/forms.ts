import type { Data, Field, FormCode, FormDef, L, Option } from './types';
import { bighaToM2, mslToPwd, pwdToMsl, toMsl } from './lib/calc';
import { BIGHA_M2_STANDARD, DESIGN_CREST_MSL, PWD_MSL_OFFSET_M } from './lib/constants';
import { distanceM, bearingDeg, polygonAreaKm2, polylineLengthM } from './lib/geo';
import { levelResult, sectionMetrics } from './lib/section';

const l = (en: string, bn: string): L => ({ en, bn });
const o = (v: string, en: string, bn: string): Option => ({ v, l: l(en, bn) });
const r3 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
const num = (v: any): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const DATUM: Option[] = [o('MSL', 'm MSL', 'মি MSL'), o('PWD', 'm PWD', 'মি PWD')];
const YESNO_UNK: Option[] = [o('yes', 'Yes', 'হ্যাঁ'), o('no', 'No', 'না'), o('unknown', 'Unknown', 'জানা নেই')];
const EVENT: Option[] = [o('BICHHAT_2025', 'Bichhat breach, 31 Mar 2025', 'বিছট ভাঙন, ৩১ মার্চ ২০২৫'), o('OTHER', 'Other event', 'অন্য ঘটনা')];
const LEVEL_METHOD: Option[] = [
  o('AUTO_LEVEL', 'Auto level', 'অটো লেভেল'),
  o('RTK', 'RTK GNSS', 'RTK GNSS'),
  o('ESTIMATED', 'Estimated / not surveyed', 'আনুমানিক / জরিপ হয়নি'),
];

function centroid(pts: { lat: number; lon: number }[] | undefined) {
  if (!pts?.length) return null;
  return { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lon: pts.reduce((s, p) => s + p.lon, 0) / pts.length };
}

// ------------------------------------------------------------------
// 1. Survey session
// ------------------------------------------------------------------
const SESSION: FormDef = {
  code: 'SESSION',
  sheet: 'S5_Sessions',
  title: l('Survey session (start of day)', 'জরিপ সেশন (দিনের শুরু)'),
  short: l('Session', 'সেশন'),
  color: '#455a64',
  icon: '📅',
  gps: 'optional',
  fields: [
    { key: 'session_date', label: l('Date', 'তারিখ'), type: 'date', required: true, desc: 'Survey date (Asia/Dhaka)' },
    { key: 'team_members', label: l('Team members', 'দলের সদস্য'), type: 'team', required: true, desc: 'Team members present (semicolon separated)' },
    { key: 'start_time', label: l('Start time', 'শুরুর সময়'), type: 'time', required: true, desc: 'Fieldwork start time, local (UTC+06:00)' },
    { key: 'end_time', label: l('End time', 'শেষের সময়'), type: 'time', desc: 'Fieldwork end time, local (UTC+06:00)' },
    {
      key: 'weather',
      label: l('Weather', 'আবহাওয়া'),
      type: 'select',
      required: true,
      desc: 'Weather during the session (visual)',
      options: [
        o('sunny', 'Sunny', 'রৌদ্রোজ্জ্বল'),
        o('cloudy', 'Cloudy', 'মেঘলা'),
        o('light_rain', 'Light rain', 'হালকা বৃষ্টি'),
        o('heavy_rain', 'Heavy rain', 'ভারী বৃষ্টি'),
        o('windy', 'Windy', 'ঝোড়ো হাওয়া'),
        o('storm', 'Storm', 'ঝড়'),
      ],
    },
    {
      key: 'river_state',
      label: l('River state', 'নদীর অবস্থা'),
      type: 'select',
      desc: 'Tide state of the river at the start of work (visual)',
      options: [
        o('rising', 'Rising (flood tide)', 'জোয়ার আসছে'),
        o('falling', 'Falling (ebb tide)', 'ভাটা চলছে'),
        o('high_slack', 'High water slack', 'পূর্ণ জোয়ার'),
        o('low_slack', 'Low water slack', 'পূর্ণ ভাটা'),
        o('unknown', 'Unknown', 'জানা নেই'),
      ],
    },
    { key: 'hw_time_local', label: l('Time of high water observed locally', 'স্থানীয়ভাবে দেখা পূর্ণ জোয়ারের সময়'), type: 'time', desc: 'Local time of high water observed at the site (UTC+06:00)' },
    { key: 'gauge_id', label: l('Tide gauge ID (if read)', 'জোয়ার গেজ আইডি (যদি পড়া হয়)'), type: 'text', desc: 'Gauge read during the session, if any' },
    { key: 'gauge_reading_m', label: l('Tide gauge reading', 'গেজ রিডিং'), type: 'number', unit: 'm', min: -5, max: 10, step: 0.01, desc: 'Gauge staff reading', method: 'Read from gauge staff', showIf: (d) => !!d.gauge_id },
    { key: 'gauge_time', label: l('Gauge reading time', 'গেজ পড়ার সময়'), type: 'time', desc: 'Local time of the gauge reading', showIf: (d) => !!d.gauge_id },
    {
      key: 'rtk_model',
      label: l('RTK GNSS model', 'RTK GNSS মডেল'),
      type: 'text',
      section: l('Equipment used (leave blank if not used)', 'ব্যবহৃত যন্ত্রপাতি (ব্যবহার না হলে খালি রাখুন)'),
      desc: 'Make and model of RTK GNSS receiver, blank if not used',
    },
    { key: 'rtk_correction', label: l('RTK correction source', 'RTK সংশোধনের উৎস'), type: 'text', desc: 'RTK correction source (base station / network), blank if not used', showIf: (d) => !!d.rtk_model },
    { key: 'level_model', label: l('Auto level model', 'অটো লেভেল মডেল'), type: 'text', desc: 'Make and model of the automatic level, blank if not used' },
    { key: 'handheld_gps_model', label: l('Handheld GPS / phone model', 'হ্যান্ডহেল্ড জিপিএস / ফোন মডেল'), type: 'text', desc: 'Handheld GPS receiver or phone used for positions' },
    { key: 'tape', label: l('Measuring tape', 'মাপার ফিতা'), type: 'text', desc: 'Measuring tape (type, length)' },
    { key: 'staff', label: l('Levelling staff', 'লেভেলিং স্টাফ'), type: 'text', desc: 'Levelling staff (type, length)' },
    {
      key: 'bm_id',
      label: l('Benchmark used', 'ব্যবহৃত বেঞ্চমার্ক'),
      type: 'benchmark',
      section: l('Benchmark', 'বেঞ্চমার্ক'),
      desc: 'ID of the benchmark used for levelling (links to S6_Benchmarks if surveyed in the app)',
    },
    { key: 'bm_desc', label: l('Benchmark description', 'বেঞ্চমার্কের বিবরণ'), type: 'textarea', desc: 'Description of the benchmark' },
    { key: 'bm_elev', label: l('Benchmark known elevation', 'বেঞ্চমার্কের জানা উচ্চতা'), type: 'number', unit: 'm', min: -10, max: 10, step: 0.001, desc: 'Known elevation of the benchmark in the datum given in bm_datum' },
    { key: 'bm_datum', label: l('Benchmark datum', 'বেঞ্চমার্ক ডেটাম'), type: 'select', options: DATUM, desc: 'Datum of bm_elev', showIf: (d) => num(d.bm_elev) != null, required: true },
    {
      key: 'bm_elev_msl',
      label: l('Benchmark elevation (MSL)', 'বেঞ্চমার্ক উচ্চতা (MSL)'),
      type: 'computed',
      unit: 'm MSL',
      desc: 'Benchmark elevation in m MSL',
      method: `bm_elev if datum MSL; bm_elev − ${PWD_MSL_OFFSET_M} if datum PWD`,
      compute: (d) => (num(d.bm_elev) == null ? null : toMsl(d.bm_elev, d.bm_datum ?? 'MSL')),
    },
  ],
};

// ------------------------------------------------------------------
// 2. Benchmark
// ------------------------------------------------------------------
const BM: FormDef = {
  code: 'BM',
  sheet: 'S6_Benchmarks',
  title: l('Benchmark / reference point', 'বেঞ্চমার্ক / রেফারেন্স পয়েন্ট'),
  short: l('Benchmark', 'বেঞ্চমার্ক'),
  color: '#6a1b9a',
  icon: '📍',
  gps: 'required',
  photoKinds: [o('site', 'Benchmark', 'বেঞ্চমার্ক'), o('document', 'Document', 'নথি'), o('other', 'Other', 'অন্যান্য')],
  fields: [
    { key: 'bm_id', label: l('Benchmark ID', 'বেঞ্চমার্ক আইডি'), type: 'text', required: true, desc: 'Benchmark identifier as written on the mark or in the source document' },
    { key: 'description', label: l('Description', 'বিবরণ'), type: 'textarea', required: true, desc: 'Description of the mark and how to find it' },
    { key: 'elev', label: l('Elevation', 'উচ্চতা'), type: 'number', unit: 'm', min: -10, max: 10, step: 0.001, required: true, desc: 'Published elevation of the benchmark in the datum given in datum' },
    { key: 'datum', label: l('Datum', 'ডেটাম'), type: 'select', options: DATUM, required: true, desc: 'Datum of elev: MSL or PWD' },
    {
      key: 'elev_source',
      label: l('Source of elevation', 'উচ্চতার উৎস'),
      type: 'select',
      required: true,
      desc: 'Organisation that published the elevation',
      options: [o('BWDB', 'BWDB', 'বাপাউবো (BWDB)'), o('SOB', 'Survey of Bangladesh', 'সার্ভে অব বাংলাদেশ'), o('OTHER', 'Other', 'অন্যান্য')],
    },
    { key: 'elev_source_other', label: l('Other source', 'অন্য উৎস'), type: 'text', required: true, desc: 'Source if elev_source = OTHER', showIf: (d) => d.elev_source === 'OTHER' },
    { key: 'elev_doc_ref', label: l('Document reference', 'নথির রেফারেন্স'), type: 'text', desc: 'Reference of the document giving the elevation (photo attached with kind = document)' },
    {
      key: 'elev_msl',
      label: l('Elevation (MSL)', 'উচ্চতা (MSL)'),
      type: 'computed',
      unit: 'm MSL',
      desc: 'Benchmark elevation, m MSL',
      method: `MSL = PWD − ${PWD_MSL_OFFSET_M} m`,
      compute: (d) => (num(d.elev) == null ? null : toMsl(d.elev, d.datum ?? 'MSL')),
    },
    {
      key: 'elev_pwd',
      label: l('Elevation (PWD)', 'উচ্চতা (PWD)'),
      type: 'computed',
      unit: 'm PWD',
      desc: 'Benchmark elevation, m PWD',
      method: `PWD = MSL + ${PWD_MSL_OFFSET_M} m`,
      compute: (d) => (num(d.elev) == null ? null : d.datum === 'PWD' ? d.elev : mslToPwd(d.elev)),
    },
    {
      key: 'conversion',
      label: l('Conversion applied', 'প্রয়োগকৃত রূপান্তর'),
      type: 'computed',
      desc: 'Datum conversion written out',
      method: `MSL = PWD − ${PWD_MSL_OFFSET_M} m`,
      compute: (d) => {
        if (num(d.elev) == null || !d.datum) return null;
        return d.datum === 'PWD'
          ? `MSL = PWD − ${PWD_MSL_OFFSET_M} = ${d.elev.toFixed(3)} − ${PWD_MSL_OFFSET_M} = ${pwdToMsl(d.elev).toFixed(3)} m MSL`
          : `PWD = MSL + ${PWD_MSL_OFFSET_M} = ${d.elev.toFixed(3)} + ${PWD_MSL_OFFSET_M} = ${mslToPwd(d.elev).toFixed(3)} m PWD`;
      },
    },
  ],
};

// ------------------------------------------------------------------
// 3. Embankment cross-section
// ------------------------------------------------------------------
const metric = (k: keyof NonNullable<ReturnType<typeof sectionMetrics>>) => (d: Data) => {
  const m = sectionMetrics(d);
  return m ? (m[k] as any) : null;
};
const yes = (k: string) => (d: Data) => d[k] === 'yes';

const CREST: FormDef = {
  code: 'CREST',
  sheet: 'S7_CrestSurvey',
  title: l('Embankment cross-section (crest and slopes)', 'বাঁধের প্রস্থচ্ছেদ (ক্রেস্ট ও ঢাল)'),
  short: l('Cross-section', 'প্রস্থচ্ছেদ'),
  color: '#c62828',
  icon: '⛰️',
  gps: 'required',
  photoKinds: [o('along_crest', 'Along crest', 'ক্রেস্ট বরাবর'), o('river_side', 'River side', 'নদীর দিক'), o('land_side', 'Land side', 'ভূমির দিক'), o('defect', 'Defect', 'ত্রুটি'), o('other', 'Other', 'অন্যান্য')],
  fields: [
    {
      key: 'section_id',
      label: l('Section name', 'প্রস্থচ্ছেদের নাম'),
      type: 'text',
      section: l('Location', 'অবস্থান'),
      desc: 'Surveyor’s name for the cross-section (e.g. XS-03)',
    },
    { key: 'chainage_km', label: l('Chainage', 'চেইনেজ'), type: 'number', unit: 'km', min: 0, max: 300, step: 0.001, desc: 'Chainage along the embankment, entered manually', method: 'Read from BWDB km post / drawing; entered by surveyor' },
    { key: 'chainage_source', label: l('Chainage source', 'চেইনেজের উৎস'), type: 'text', desc: 'Where the chainage came from (km post, drawing, estimated)', showIf: (d) => num(d.chainage_km) != null },
    {
      key: 'river_side_dir',
      label: l('River side is towards', 'নদী কোন দিকে'),
      type: 'select',
      required: true,
      desc: 'Compass direction from the crest towards the river side',
      options: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((v) => o(v, v, v)),
    },
    {
      key: 'method',
      label: l('Survey method', 'জরিপ পদ্ধতি'),
      type: 'select',
      required: true,
      section: l('Measurements', 'পরিমাপ'),
      desc: 'Method used for elevations',
      options: [o('AUTO_LEVEL', 'Auto level', 'অটো লেভেল'), o('RTK', 'RTK GNSS', 'RTK GNSS'), o('HANDHELD', 'Handheld GPS (location only)', 'হ্যান্ডহেল্ড জিপিএস (শুধু অবস্থান)')],
    },
    { key: 'levels', label: l('Levelling table', 'লেভেলিং টেবিল'), type: 'levels', noColumn: true, desc: 'Levelling readings (exported to S7a_CrestPoints)', showIf: (d) => d.method === 'AUTO_LEVEL' },
    { key: 'rtk', label: l('RTK points', 'RTK পয়েন্ট'), type: 'rtk', noColumn: true, desc: 'RTK points (exported to S7a_CrestPoints)', showIf: (d) => d.method === 'RTK' },
    { key: 'profile', label: l('Cross-section profile', 'প্রস্থচ্ছেদ প্রোফাইল'), type: 'profile', noColumn: true, desc: '', showIf: (d) => d.method === 'AUTO_LEVEL' || d.method === 'RTK' },
    {
      key: 'level_bm_id',
      label: l('Levelling benchmark', 'লেভেলিং বেঞ্চমার্ক'),
      type: 'computed',
      desc: 'Benchmark used as first backsight',
      compute: (d) => (d.method === 'AUTO_LEVEL' ? d.levels?.bm_id ?? null : null),
    },
    {
      key: 'level_sum_bs',
      label: l('ΣBS', 'ΣBS'),
      type: 'computed',
      unit: 'm',
      desc: 'Sum of backsights',
      compute: (d) => (d.method === 'AUTO_LEVEL' ? levelResult(d)?.sumBS ?? null : null),
    },
    {
      key: 'level_sum_fs',
      label: l('ΣFS', 'ΣFS'),
      type: 'computed',
      unit: 'm',
      desc: 'Sum of foresights',
      compute: (d) => (d.method === 'AUTO_LEVEL' ? levelResult(d)?.sumFS ?? null : null),
    },
    {
      key: 'level_check_m',
      label: l('Arithmetic check', 'গাণিতিক যাচাই'),
      type: 'computed',
      unit: 'm',
      desc: '(ΣBS − ΣFS) − (last RL − first RL); must be 0',
      method: 'Height-of-instrument reduction; intermediate sights excluded',
      compute: (d) => (d.method === 'AUTO_LEVEL' ? levelResult(d)?.check ?? null : null),
    },
    {
      key: 'level_check_ok',
      label: l('Check passed', 'যাচাই সফল'),
      type: 'computed',
      desc: 'yes if the arithmetic check is 0 and the table has no errors',
      compute: (d) => {
        if (d.method !== 'AUTO_LEVEL') return null;
        const r = levelResult(d);
        return r ? (r.ok ? 'yes' : 'no') : null;
      },
    },
    {
      key: 'rtk_n_fixed',
      label: l('RTK points with fixed solution', 'ফিক্সড সমাধানসহ RTK পয়েন্ট'),
      type: 'computed',
      desc: 'Number of RTK points with fix status = fixed',
      compute: (d) => (d.method === 'RTK' ? (d.rtk ?? []).filter((r: any) => r.fix === 'fixed').length : null),
    },
    {
      key: 'rtk_n_float',
      label: l('RTK points with float solution', 'ফ্লোট সমাধানসহ RTK পয়েন্ট'),
      type: 'computed',
      desc: 'Number of RTK points with fix status = float',
      compute: (d) => (d.method === 'RTK' ? (d.rtk ?? []).filter((r: any) => r.fix === 'float').length : null),
    },
    {
      key: 'crest_elev_msl',
      label: l('Crest elevation', 'ক্রেস্টের উচ্চতা'),
      type: 'computed',
      unit: 'm MSL',
      section: l('Computed results', 'হিসাবকৃত ফলাফল'),
      desc: 'Surveyed crest elevation',
      method: 'Elevation of point CREST_CL; if absent, the higher of RS_CREST_EDGE and LS_CREST_EDGE',
      compute: metric('crest_elev_msl'),
    },
    { key: 'crest_elev_pwd', label: l('Crest elevation (PWD)', 'ক্রেস্টের উচ্চতা (PWD)'), type: 'computed', unit: 'm PWD', desc: 'Crest elevation in m PWD', method: `crest_elev_msl + ${PWD_MSL_OFFSET_M}`, compute: metric('crest_elev_pwd') },
    {
      key: 'crest_vs_design_m',
      label: l(`Crest − design (${DESIGN_CREST_MSL} m MSL)`, `ক্রেস্ট − নকশা (${DESIGN_CREST_MSL} মি MSL)`),
      type: 'computed',
      unit: 'm',
      desc: `Surveyed crest minus design crest ${DESIGN_CREST_MSL} m MSL (4.27 m PWD); negative = below design`,
      method: `crest_elev_msl − ${DESIGN_CREST_MSL}`,
      compute: (d) => r3(metric('crest_elev_msl')(d) != null ? metric('crest_elev_msl')(d) - DESIGN_CREST_MSL : null),
    },
    { key: 'crest_width_m', label: l('Crest width', 'ক্রেস্টের প্রস্থ'), type: 'computed', unit: 'm', desc: 'Crest width', method: '|offset(LS_CREST_EDGE) − offset(RS_CREST_EDGE)|', compute: metric('crest_width_m') },
    { key: 'rs_slope_1_in', label: l('River-side slope 1:x', 'নদী-পাশের ঢাল ১:x'), type: 'computed', unit: 'x (H:V)', desc: 'River-side slope, horizontal per 1 vertical', method: 'horizontal distance RS_TOE→RS_CREST_EDGE / height difference', compute: metric('rs_slope_1_in') },
    { key: 'ls_slope_1_in', label: l('Land-side slope 1:x', 'ভূমি-পাশের ঢাল ১:x'), type: 'computed', unit: 'x (H:V)', desc: 'Land-side slope, horizontal per 1 vertical', method: 'horizontal distance LS_TOE→LS_CREST_EDGE / height difference', compute: metric('ls_slope_1_in') },
    { key: 'height_above_land_m', label: l('Height above land', 'ভূমি থেকে উচ্চতা'), type: 'computed', unit: 'm', desc: 'Embankment height above the land behind it', method: 'crest_elev_msl − GROUND_LS (or LS_TOE if GROUND_LS missing)', compute: metric('height_above_land_m') },
    { key: 'fb_261_m', label: l('Freeboard vs 2.61 m MSL', 'ফ্রিবোর্ড (২.৬১ মি MSL)'), type: 'computed', unit: 'm', desc: 'Freeboard against the Bichhat failure level 2.61 m MSL (SW26, 31 Mar 2025)', method: 'crest_elev_msl − 2.61', compute: metric('fb_261_m') },
    { key: 'fb_286_m', label: l('Freeboard vs 2.86 m MSL', 'ফ্রিবোর্ড (২.৮৬ মি MSL)'), type: 'computed', unit: 'm', desc: 'Freeboard against the 2022–2025 SW26 maximum 2.86 m MSL', method: 'crest_elev_msl − 2.86', compute: metric('fb_286_m') },
    { key: 'calc_notes', label: l('Calculation notes', 'হিসাবের নোট'), type: 'computed', desc: 'Notes on fall-backs used in the calculation', compute: (d) => sectionMetrics(d)?.notes.join('; ') || null },
    // Condition checklist
    { key: 'cracks', label: l('Cracks', 'ফাটল'), type: 'yesno', required: true, section: l('Condition checklist', 'অবস্থা চেকলিস্ট'), desc: 'Cracks present on crest or slopes' },
    { key: 'crack_length_m', label: l('Crack length', 'ফাটলের দৈর্ঘ্য'), type: 'number', unit: 'm', min: 0, max: 200, step: 0.1, desc: 'Length of the largest crack', method: 'Tape', showIf: yes('cracks') },
    { key: 'crack_width_m', label: l('Crack width', 'ফাটলের প্রস্থ'), type: 'number', unit: 'm', min: 0, max: 0.5, step: 0.001, desc: 'Maximum crack width (0.005 m = 5 mm)', method: 'Tape', showIf: yes('cracks') },
    {
      key: 'crack_direction',
      label: l('Crack direction', 'ফাটলের দিক'),
      type: 'select',
      desc: 'Direction of cracks relative to the embankment axis',
      showIf: yes('cracks'),
      options: [o('longitudinal', 'Along the embankment', 'বাঁধ বরাবর'), o('transverse', 'Across the embankment', 'বাঁধের আড়াআড়ি'), o('diagonal', 'Diagonal', 'কোণাকুণি'), o('random', 'Random', 'এলোমেলো')],
    },
    { key: 'slips', label: l('Slips or slumps', 'ধস বা স্লাইড'), type: 'yesno', required: true, desc: 'Slope slips or slumps present' },
    { key: 'slip_side', label: l('Slip side', 'ধসের দিক'), type: 'select', desc: 'Side of the slip', showIf: yes('slips'), options: [o('river', 'River side', 'নদীর দিক'), o('land', 'Land side', 'ভূমির দিক'), o('both', 'Both', 'উভয়')] },
    { key: 'seepage', label: l('Seepage or piping', 'চুইয়ে পড়া বা পাইপিং'), type: 'yesno', required: true, desc: 'Seepage or piping observed' },
    { key: 'seepage_kind', label: l('Seepage type', 'চুইয়ে পড়ার ধরন'), type: 'select', desc: 'Seepage type', showIf: yes('seepage'), options: [o('seepage', 'Wet patch / seepage', 'ভেজা দাগ / চুইয়ে পড়া'), o('piping', 'Piping (soil carried out)', 'পাইপিং (মাটি বের হচ্ছে)'), o('both', 'Both', 'উভয়')] },
    { key: 'holes', label: l('Rat or crab holes', 'ইঁদুর বা কাঁকড়ার গর্ত'), type: 'yesno', required: true, desc: 'Rat or crab holes present' },
    { key: 'holes_kind', label: l('Hole type', 'গর্তের ধরন'), type: 'select', desc: 'Animal responsible', showIf: yes('holes'), options: [o('rat', 'Rat', 'ইঁদুর'), o('crab', 'Crab', 'কাঁকড়া'), o('both', 'Both', 'উভয়'), o('unknown', 'Unknown', 'জানা নেই')] },
    { key: 'toe_erosion', label: l('Toe erosion', 'পাদদেশে ক্ষয়'), type: 'yesno', required: true, desc: 'River-side toe erosion present' },
    { key: 'bank_erosion_dist_m', label: l('Crest edge to bank line', 'ক্রেস্টের কিনারা থেকে নদীর পাড়'), type: 'number', unit: 'm', min: 0, max: 500, step: 0.1, desc: 'Horizontal distance from river-side crest edge to the river bank line', method: 'Tape' },
    { key: 'revetment_missing', label: l('Missing revetment', 'প্রতিরক্ষা কাজ অনুপস্থিত'), type: 'select', options: [...YESNO_UNK, o('none_built', 'No revetment built', 'প্রতিরক্ষা কাজ নেই')], desc: 'Revetment (blocks / geobags) missing or displaced' },
    {
      key: 'vegetation',
      label: l('Vegetation cover', 'উদ্ভিদ আচ্ছাদন'),
      type: 'select',
      desc: 'Vegetation cover on slopes',
      options: [o('none', 'Bare', 'খালি'), o('sparse', 'Sparse grass', 'হালকা ঘাস'), o('grass', 'Good grass', 'ভালো ঘাস'), o('shrubs', 'Shrubs', 'ঝোপঝাড়'), o('trees', 'Trees', 'গাছ')],
    },
    { key: 'recent_repair', label: l('Recent repair', 'সাম্প্রতিক মেরামত'), type: 'yesno', required: true, desc: 'Recent repair visible' },
    { key: 'repair_type', label: l('Repair type', 'মেরামতের ধরন'), type: 'multi', desc: 'Type of repair', showIf: yes('recent_repair'), options: [o('geobags', 'Geobags', 'জিওব্যাগ'), o('earth_fill', 'Earth fill', 'মাটি ভরাট'), o('blocks', 'CC blocks', 'সিসি ব্লক'), o('other', 'Other', 'অন্যান্য')] },
    { key: 'repair_date', label: l('Repair date (if known)', 'মেরামতের তারিখ (জানা থাকলে)'), type: 'date', desc: 'Date of repair, if known', showIf: yes('recent_repair') },
    { key: 'crest_use', label: l('Crest use', 'ক্রেস্টের ব্যবহার'), type: 'multi', desc: 'Use of the crest', options: [o('road', 'Road', 'রাস্তা'), o('houses', 'Houses', 'বসতবাড়ি'), o('shops', 'Shops', 'দোকান'), o('none', 'None', 'কিছু না'), o('other', 'Other', 'অন্যান্য')] },
    {
      key: 'soil_type',
      label: l('Embankment soil (visual)', 'বাঁধের মাটি (চোখে দেখা)'),
      type: 'select',
      section: l('Material', 'উপাদান'),
      desc: 'Visual soil type of the embankment',
      method: 'Visual-manual field description',
      options: [o('clay', 'Clay', 'কাদামাটি'), o('silty_clay', 'Silty clay', 'পলিমিশ্রিত কাদা'), o('silt', 'Silt', 'পলি'), o('sandy_silt', 'Sandy silt', 'বালুমিশ্রিত পলি'), o('sand', 'Sand', 'বালু'), o('mixed', 'Mixed / other', 'মিশ্র / অন্যান্য')],
    },
    { key: 'soil_sample_id', label: l('Soil sample ID (if taken)', 'মাটির নমুনা আইডি (নেওয়া হলে)'), type: 'text', desc: 'Sample ID linking to S12_Soil' },
  ],
};

// ------------------------------------------------------------------
// 4. Breach geometry
// ------------------------------------------------------------------
const BREACH: FormDef = {
  code: 'BREACH',
  sheet: 'S8_Breach',
  title: l('Breach geometry', 'ভাঙনের জ্যামিতি'),
  short: l('Breach', 'ভাঙন'),
  color: '#ef6c00',
  icon: '💥',
  gps: 'required',
  photoKinds: [o('river_side', 'From river side', 'নদীর দিক থেকে'), o('land_side', 'From land side', 'ভূমির দিক থেকে'), o('along_crest', 'Along the crest', 'ক্রেস্ট বরাবর'), o('other', 'Other', 'অন্যান্য')],
  fields: [
    { key: 'breach_id', label: l('Breach ID', 'ভাঙন আইডি'), type: 'text', required: true, desc: 'Breach identifier (e.g. BICHHAT-2025)' },
    { key: 'failure_date', label: l('Date of failure (if known)', 'ভাঙনের তারিখ (জানা থাকলে)'), type: 'date', desc: 'Date of failure' },
    { key: 'inventory_id', label: l('Matching inventory record', 'মিলে যাওয়া তালিকা রেকর্ড'), type: 'inventory', desc: 'ID of the matching record in Breach_Inventory_Satkhira_v2 (B01–B45), blank if none' },
    { key: 'top_width_m', label: l('Top width', 'উপরের প্রস্থ'), type: 'number', unit: 'm', min: 0.5, max: 1000, step: 0.1, section: l('Measurements', 'পরিমাপ'), desc: 'Breach width at crest level', method: 'Tape or laser rangefinder' },
    { key: 'bottom_width_m', label: l('Bottom width', 'নিচের প্রস্থ'), type: 'number', unit: 'm', min: 0, max: 1000, step: 0.1, desc: 'Breach width at the bottom', method: 'Tape or laser rangefinder' },
    { key: 'bottom_elev', label: l('Bottom elevation', 'তলদেশের উচ্চতা'), type: 'number', unit: 'm', min: -10, max: 10, step: 0.001, desc: 'Breach bottom elevation in bottom_datum' },
    { key: 'bottom_datum', label: l('Bottom elevation datum', 'তলদেশ ডেটাম'), type: 'select', options: DATUM, required: true, desc: 'Datum of bottom_elev', showIf: (d) => num(d.bottom_elev) != null },
    { key: 'bottom_elev_method', label: l('Bottom elevation method', 'তলদেশ মাপার পদ্ধতি'), type: 'select', options: LEVEL_METHOD, required: true, desc: 'How bottom_elev was obtained', showIf: (d) => num(d.bottom_elev) != null },
    { key: 'bottom_elev_msl', label: l('Bottom elevation (MSL)', 'তলদেশের উচ্চতা (MSL)'), type: 'computed', unit: 'm MSL', desc: 'Breach bottom elevation, m MSL', method: 'Converted with MSL = PWD − 0.46', compute: (d) => (num(d.bottom_elev) == null ? null : toMsl(d.bottom_elev, d.bottom_datum ?? 'MSL')) },
    { key: 'scour_depth_m', label: l('Scour hole depth', 'স্কাওর গর্তের গভীরতা'), type: 'number', unit: 'm', min: 0, max: 30, step: 0.1, desc: 'Depth of the scour hole below surrounding ground', method: 'Sounding pole / staff' },
    { key: 'end_a', label: l('GPS trace — breach end A', 'জিপিএস ট্রেস — ভাঙনের প্রান্ত A'), type: 'points', noColumn: true, desc: 'Points along breach end A (exported to field_points.geojson)' },
    { key: 'end_b', label: l('GPS trace — breach end B', 'জিপিএস ট্রেস — ভাঙনের প্রান্ত B'), type: 'points', noColumn: true, desc: 'Points along breach end B' },
    {
      key: 'gps_end_distance_m',
      label: l('Distance between ends (GPS)', 'প্রান্তদ্বয়ের দূরত্ব (জিপিএস)'),
      type: 'computed',
      unit: 'm',
      desc: 'Distance between the centroids of the end A and end B traces (check on top width; limited by GPS accuracy)',
      method: 'Great-circle distance between trace centroids',
      compute: (d) => {
        const a = centroid(d.end_a);
        const b = centroid(d.end_b);
        return a && b ? Math.round(distanceM(a, b) * 10) / 10 : null;
      },
    },
    {
      key: 'orientation_deg',
      label: l('Breach orientation (A→B)', 'ভাঙনের দিক (A→B)'),
      type: 'computed',
      unit: '° from true N',
      desc: 'Bearing from end A centroid to end B centroid',
      method: 'Initial great-circle bearing between trace centroids',
      compute: (d) => {
        const a = centroid(d.end_a);
        const b = centroid(d.end_b);
        return a && b ? Math.round(bearingDeg(a, b) * 10) / 10 : null;
      },
    },
    { key: 'ring_dike', label: l('Ring dike present', 'রিং বাঁধ আছে'), type: 'select', options: YESNO_UNK, section: l('Repair', 'মেরামত'), required: true, desc: 'Ring dike built around the breach' },
    { key: 'closure_dike', label: l('Closure dike present', 'ক্লোজার বাঁধ আছে'), type: 'select', options: YESNO_UNK, required: true, desc: 'Breach closed by a closure dike' },
    { key: 'repair_length_m', label: l('Repair dike length', 'মেরামত বাঁধের দৈর্ঘ্য'), type: 'number', unit: 'm', min: 1, max: 5000, step: 1, desc: 'Length of the ring or closure dike', showIf: (d) => d.ring_dike === 'yes' || d.closure_dike === 'yes' },
    { key: 'repair_crest', label: l('Repair dike crest elevation', 'মেরামত বাঁধের ক্রেস্ট উচ্চতা'), type: 'number', unit: 'm', min: -10, max: 10, step: 0.001, desc: 'Crest elevation of the repair dike in repair_crest_datum', showIf: (d) => d.ring_dike === 'yes' || d.closure_dike === 'yes' },
    { key: 'repair_crest_datum', label: l('Repair crest datum', 'মেরামত ক্রেস্ট ডেটাম'), type: 'select', options: DATUM, required: true, desc: 'Datum of repair_crest', showIf: (d) => num(d.repair_crest) != null },
    { key: 'repair_crest_msl', label: l('Repair crest (MSL)', 'মেরামত ক্রেস্ট (MSL)'), type: 'computed', unit: 'm MSL', desc: 'Repair dike crest, m MSL', compute: (d) => (num(d.repair_crest) == null ? null : toMsl(d.repair_crest, d.repair_crest_datum ?? 'MSL')) },
    { key: 'closure_date', label: l('Closure date', 'বন্ধ করার তারিখ'), type: 'date', desc: 'Date the breach was closed', showIf: (d) => d.closure_dike === 'yes' },
    {
      key: 'repaired_by',
      label: l('Repaired by', 'কে মেরামত করেছে'),
      type: 'multi',
      desc: 'Who repaired the breach',
      showIf: (d) => d.ring_dike === 'yes' || d.closure_dike === 'yes',
      options: [o('BWDB', 'BWDB', 'বাপাউবো'), o('contractor', 'Contractor', 'ঠিকাদার'), o('community', 'Community (voluntary)', 'এলাকাবাসী (স্বেচ্ছাশ্রম)'), o('UP', 'Union Parishad', 'ইউনিয়ন পরিষদ'), o('army', 'Army', 'সেনাবাহিনী'), o('other', 'Other', 'অন্যান্য')],
    },
  ],
};

// ------------------------------------------------------------------
// 5. Flood extent boundary
// ------------------------------------------------------------------
const FLOOD: FormDef = {
  code: 'FLOOD',
  sheet: 'S15_FloodBoundary',
  title: l('Flood extent boundary', 'বন্যার সীমানা'),
  short: l('Flood boundary', 'বন্যার সীমানা'),
  color: '#1565c0',
  icon: '🌊',
  gps: 'optional',
  fields: [
    { key: 'event', label: l('Flood event', 'বন্যার ঘটনা'), type: 'select', options: EVENT, required: true, desc: 'Flood event the boundary refers to', default: 'BICHHAT_2025' },
    { key: 'event_other', label: l('Other event', 'অন্য ঘটনা'), type: 'text', required: true, desc: 'Event if event = OTHER', showIf: (d) => d.event === 'OTHER' },
    {
      key: 'kind',
      label: l('Type', 'ধরন'),
      type: 'select',
      required: true,
      desc: 'TRACK = walked boundary line; POINT = single boundary point (record GPS)',
      options: [o('TRACK', 'Walk the boundary (track)', 'সীমানা ধরে হাঁটা (ট্র্যাক)'), o('POINT', 'Single boundary point', 'একক সীমানা বিন্দু')],
    },
    { key: 'track', label: l('Boundary track', 'সীমানা ট্র্যাক'), type: 'track', noColumn: true, desc: 'Track points (exported to flood_boundary.geojson)', showIf: (d) => d.kind === 'TRACK' },
    {
      key: 'point_source',
      label: l('Source', 'উৎস'),
      type: 'select',
      required: true,
      desc: 'Source of a single boundary point',
      showIf: (d) => d.kind === 'POINT',
      options: [o('observed_mark', 'Observed mark', 'দেখা চিহ্ন'), o('local_report', 'Local report', 'স্থানীয়দের তথ্য'), o('surveyor_judgement', 'Surveyor’s judgement', 'জরিপকারীর বিচার')],
    },
    { key: 'track_source', label: l('Boundary identified from', 'সীমানা যেভাবে চিহ্নিত'), type: 'select', desc: 'How the walked boundary was identified', showIf: (d) => d.kind === 'TRACK', options: [o('observed_mark', 'Observed marks', 'দেখা চিহ্ন'), o('local_report', 'Local reports', 'স্থানীয়দের তথ্য'), o('surveyor_judgement', 'Surveyor’s judgement', 'জরিপকারীর বিচার'), o('mixed', 'Mixed', 'মিশ্র')] },
    { key: 'track_n_points', label: l('Track points', 'ট্র্যাক পয়েন্ট'), type: 'computed', desc: 'Number of track points', compute: (d) => (d.kind === 'TRACK' ? d.track?.points?.length ?? 0 : null) },
    {
      key: 'track_length_m',
      label: l('Track length', 'ট্র্যাকের দৈর্ঘ্য'),
      type: 'computed',
      unit: 'm',
      desc: 'Length of the boundary line (closing segment included if closed)',
      method: 'Sum of great-circle segments',
      compute: (d) => {
        const p = d.track?.points ?? [];
        if (d.kind !== 'TRACK' || p.length < 2) return null;
        return Math.round(polylineLengthM(d.track.closed ? [...p, p[0]] : p));
      },
    },
    { key: 'track_closed', label: l('Polygon closed', 'বহুভুজ বন্ধ'), type: 'computed', desc: 'yes if the track was closed into a polygon', compute: (d) => (d.kind === 'TRACK' ? (d.track?.closed ? 'yes' : 'no') : null) },
    {
      key: 'area_km2',
      label: l('Polygon area', 'বহুভুজের ক্ষেত্রফল'),
      type: 'computed',
      unit: 'km²',
      desc: 'Area enclosed by the closed boundary',
      method: 'Shoelace formula on UTM 45N (EPSG:32645) coordinates',
      compute: (d) => (d.kind === 'TRACK' && d.track?.closed && d.track.points.length >= 3 ? Math.round(polygonAreaKm2(d.track.points) * 10000) / 10000 : null),
    },
    { key: 'track_median_acc_m', label: l('Median track accuracy', 'ট্র্যাকের মধ্যমা নির্ভুলতা'), type: 'computed', unit: 'm', desc: 'Median horizontal accuracy of track points', compute: (d) => {
      const a = (d.track?.points ?? []).map((p: any) => p.acc).filter((x: any) => typeof x === 'number').sort((x: number, y: number) => x - y);
      return a.length ? Math.round(a[Math.floor(a.length / 2)] * 10) / 10 : null;
    } },
  ],
};

// ------------------------------------------------------------------
// 6. Flood depth / high-water mark
// ------------------------------------------------------------------
const DEPTH: FormDef = {
  code: 'DEPTH',
  sheet: 'S9_FloodDepth',
  title: l('Flood depth / high-water mark', 'বন্যার গভীরতা / উচ্চ পানির দাগ'),
  short: l('High-water mark', 'পানির দাগ'),
  color: '#00838f',
  icon: '📏',
  gps: 'required',
  photoKinds: [o('mark', 'Mark close-up', 'দাগের কাছ থেকে'), o('context', 'Context', 'আশপাশসহ'), o('other', 'Other', 'অন্যান্য')],
  fields: [
    { key: 'event', label: l('Flood event', 'বন্যার ঘটনা'), type: 'select', options: EVENT, required: true, desc: 'Flood event the mark refers to', default: 'BICHHAT_2025' },
    { key: 'event_other', label: l('Other event', 'অন্য ঘটনা'), type: 'text', required: true, desc: 'Event if event = OTHER', showIf: (d) => d.event === 'OTHER' },
    {
      key: 'mark_type',
      label: l('Type of mark', 'দাগের ধরন'),
      type: 'select',
      required: true,
      desc: 'Type of high-water mark',
      options: [o('wall_stain', 'Wall stain', 'দেয়ালে দাগ'), o('debris_line', 'Debris line', 'আবর্জনার রেখা'), o('trunk_mark', 'Tree trunk mark', 'গাছের গুঁড়িতে দাগ'), o('local_report', 'Local report', 'স্থানীয়দের তথ্য'), o('other', 'Other', 'অন্যান্য')],
    },
    { key: 'mark_height_m', label: l('Mark height above ground', 'মাটি থেকে দাগের উচ্চতা'), type: 'number', unit: 'm', min: 0, max: 6, step: 0.01, required: true, desc: 'Height of the mark above local ground', method: 'Tape, vertical from ground to mark' },
    { key: 'ground_elev', label: l('Ground elevation (if surveyed)', 'মাটির উচ্চতা (জরিপ হলে)'), type: 'number', unit: 'm', min: -10, max: 10, step: 0.001, desc: 'Ground elevation at the mark in ground_datum' },
    { key: 'ground_datum', label: l('Ground elevation datum', 'মাটির উচ্চতার ডেটাম'), type: 'select', options: DATUM, required: true, desc: 'Datum of ground_elev', showIf: (d) => num(d.ground_elev) != null },
    { key: 'ground_elev_method', label: l('Ground elevation method', 'মাটির উচ্চতা মাপার পদ্ধতি'), type: 'select', options: LEVEL_METHOD, required: true, desc: 'How ground_elev was obtained', showIf: (d) => num(d.ground_elev) != null },
    { key: 'ground_elev_msl', label: l('Ground elevation (MSL)', 'মাটির উচ্চতা (MSL)'), type: 'computed', unit: 'm MSL', desc: 'Ground elevation, m MSL', compute: (d) => (num(d.ground_elev) == null ? null : toMsl(d.ground_elev, d.ground_datum ?? 'MSL')) },
    {
      key: 'max_wl_msl',
      label: l('Maximum water level', 'সর্বোচ্চ পানির স্তর'),
      type: 'computed',
      unit: 'm MSL',
      desc: 'Maximum flood water level at the mark',
      method: 'ground_elev_msl + mark_height_m (only when the ground was surveyed)',
      compute: (d) => (num(d.ground_elev) == null || num(d.mark_height_m) == null ? null : r3(toMsl(d.ground_elev, d.ground_datum ?? 'MSL') + d.mark_height_m)),
    },
    {
      key: 'land_use',
      label: l('Land use at the point', 'স্থানের ভূমি ব্যবহার'),
      type: 'select',
      required: true,
      desc: 'Land use at the mark',
      options: [o('gher', 'Gher', 'ঘের'), o('rice', 'Rice', 'ধানক্ষেত'), o('homestead', 'Homestead', 'বসতভিটা'), o('road', 'Road', 'রাস্তা'), o('other', 'Other', 'অন্যান্য')],
    },
    {
      key: 'identified_by',
      label: l('Identified by', 'কে শনাক্ত করেছে'),
      type: 'select',
      required: true,
      desc: 'Who or what identified the mark (no names stored)',
      options: [o('surveyor', 'Surveyor (visible mark)', 'জরিপকারী (দৃশ্যমান দাগ)'), o('resident', 'Local resident', 'স্থানীয় বাসিন্দা'), o('both', 'Both', 'উভয়')],
    },
    { key: 'confidence', label: l('Confidence', 'আস্থা'), type: 'select', required: true, desc: 'Surveyor’s confidence in the mark', options: [o('high', 'High', 'উচ্চ'), o('medium', 'Medium', 'মাঝারি'), o('low', 'Low', 'নিম্ন')] },
  ],
};

// ------------------------------------------------------------------
// 7. Interview
// ------------------------------------------------------------------
const consented = (d: Data) => d.consent_given === 'yes';
const INT: FormDef = {
  code: 'INT',
  sheet: 'S10_Interviews',
  title: l('Household / key-informant interview', 'খানা / মূল তথ্যদাতা সাক্ষাৎকার'),
  short: l('Interview', 'সাক্ষাৎকার'),
  color: '#2e7d32',
  icon: '🗣️',
  gps: 'optional',
  fields: [
    { key: 'consent', label: l('Consent statement', 'সম্মতির বিবৃতি'), type: 'consent', noColumn: true, desc: '' },
    { key: 'consent_given', label: l('Consent given', 'সম্মতি দিয়েছেন'), type: 'yesno', required: true, desc: 'Respondent gave informed consent after the statement was read in Bangla. If no, nothing else is recorded.' },
    { key: 'consent_audio', label: l('Consent to audio recording', 'অডিও রেকর্ডিংয়ে সম্মতি'), type: 'yesno', required: true, desc: 'Respondent agreed to audio recording', showIf: consented },
    { key: 'respondent_code', label: l('Respondent code (anonymous)', 'উত্তরদাতা কোড (বেনামী)'), type: 'text', required: true, desc: 'Anonymous respondent code. Names and phone numbers are never stored in records.', showIf: consented },
    {
      key: 'role',
      label: l('Role', 'ভূমিকা'),
      type: 'select',
      required: true,
      showIf: consented,
      desc: 'Respondent role',
      options: [o('farmer', 'Farmer', 'কৃষক'), o('gher_owner', 'Gher owner', 'ঘের মালিক'), o('up_member', 'UP member', 'ইউপি সদস্য'), o('bwdb_staff', 'BWDB staff', 'বাপাউবো কর্মী'), o('other', 'Other', 'অন্যান্য')],
    },
    { key: 'role_other', label: l('Other role', 'অন্য ভূমিকা'), type: 'text', required: true, desc: 'Role if role = other', showIf: (d) => consented(d) && d.role === 'other' },
    {
      key: 'breach_start_date',
      label: l('Date the breach started', 'ভাঙন শুরুর তারিখ'),
      type: 'date',
      section: l('31 March 2025 breach', '৩১ মার্চ ২০২৫ এর ভাঙন'),
      default: '2025-03-31',
      desc: 'Date the breach started, as reported',
      showIf: consented,
    },
    { key: 'breach_start_time', label: l('Time the breach started', 'ভাঙন শুরুর সময়'), type: 'time', desc: 'Local time the breach started, as reported (UTC+06:00)', showIf: consented },
    {
      key: 'breach_mechanism',
      label: l('How it started', 'কীভাবে শুরু হয়েছিল'),
      type: 'multi',
      desc: 'Reported failure mechanism(s)',
      showIf: consented,
      options: [
        o('overflow', 'Overflow over the crest', 'বাঁধের উপর দিয়ে পানি উপচে'),
        o('cracks', 'Cracks', 'ফাটল'),
        o('seepage', 'Seepage', 'চুইয়ে পড়া'),
        o('sliding', 'Sliding', 'ধসে পড়া'),
        o('bank_collapse', 'Bank collapsed into the river', 'পাড় নদীতে ভেঙে পড়া'),
        o('dont_know', 'Does not know', 'জানেন না'),
      ],
    },
    { key: 'water_arrival_date', label: l('Date water reached here', 'এখানে পানি পৌঁছানোর তারিখ'), type: 'date', desc: 'Date flood water reached the respondent’s location', showIf: consented },
    { key: 'water_arrival_time', label: l('Time water reached here', 'এখানে পানি পৌঁছানোর সময়'), type: 'time', desc: 'Local time flood water reached the respondent’s location', showIf: consented },
    { key: 'max_depth_m', label: l('Maximum depth here', 'এখানে সর্বোচ্চ গভীরতা'), type: 'number', unit: 'm', min: 0, max: 6, step: 0.05, desc: 'Reported maximum water depth at the location', method: 'Respondent report (shown on body / wall where possible)', showIf: consented },
    { key: 'duration_days', label: l('How long water stayed', 'কত দিন পানি ছিল'), type: 'number', unit: 'd', min: 0, max: 365, step: 1, desc: 'Reported duration of inundation (days; 1 d = 24 h)', showIf: consented },
    { key: 'drained_date', label: l('Date fully drained', 'পানি পুরোপুরি নামার তারিখ'), type: 'date', desc: 'Reported date the water fully drained', showIf: consented },
    {
      key: 'bigha_size_m2',
      label: l('Local bigha size', 'স্থানীয় বিঘার আকার'),
      type: 'number',
      unit: 'm²',
      min: 1000,
      max: 2000,
      step: 1,
      default: BIGHA_M2_STANDARD,
      required: true,
      section: l('Losses', 'ক্ষয়ক্ষতি'),
      help: l('Standard 1 bigha = 1,338 m² (33 decimal). Ask the respondent and change if the local bigha differs.', 'প্রমাণ ১ বিঘা = ১,৩৩৮ মি² (৩৩ শতাংশ)। উত্তরদাতাকে জিজ্ঞাসা করুন এবং স্থানীয় বিঘা ভিন্ন হলে পরিবর্তন করুন।'),
      desc: 'Local bigha size confirmed with the respondent (standard 1,338 m²)',
      showIf: consented,
    },
    { key: 'bigha_confirmed', label: l('Bigha size confirmed with respondent', 'উত্তরদাতার সাথে বিঘার আকার নিশ্চিত'), type: 'yesno', required: true, desc: 'Whether the local bigha size was confirmed with the respondent', showIf: consented },
    { key: 'gher_area_bigha', label: l('Gher area affected', 'ক্ষতিগ্রস্ত ঘেরের জমি'), type: 'number', unit: 'bigha', min: 0, max: 1000, step: 0.01, desc: 'Gher area affected, as reported (local bigha)', showIf: consented },
    { key: 'gher_area_m2', label: l('Gher area affected', 'ক্ষতিগ্রস্ত ঘেরের জমি'), type: 'computed', unit: 'm²', desc: 'Gher area affected in m²', method: 'gher_area_bigha × bigha_size_m2', compute: (d) => (num(d.gher_area_bigha) == null ? null : Math.round(bighaToM2(d.gher_area_bigha, num(d.bigha_size_m2) ?? BIGHA_M2_STANDARD))) },
    { key: 'rice_area_bigha', label: l('Rice area affected', 'ক্ষতিগ্রস্ত ধানের জমি'), type: 'number', unit: 'bigha', min: 0, max: 1000, step: 0.01, desc: 'Rice area affected, as reported (local bigha)', showIf: consented },
    { key: 'rice_area_m2', label: l('Rice area affected', 'ক্ষতিগ্রস্ত ধানের জমি'), type: 'computed', unit: 'm²', desc: 'Rice area affected in m²', method: 'rice_area_bigha × bigha_size_m2', compute: (d) => (num(d.rice_area_bigha) == null ? null : Math.round(bighaToM2(d.rice_area_bigha, num(d.bigha_size_m2) ?? BIGHA_M2_STANDARD))) },
    { key: 'ghers_washed_out', label: l('Ghers washed out', 'ভেসে যাওয়া ঘেরের সংখ্যা'), type: 'int', unit: 'count', min: 0, max: 5000, desc: 'Number of ghers washed out, as reported', showIf: consented },
    { key: 'houses_damaged', label: l('Houses damaged', 'ক্ষতিগ্রস্ত ঘরবাড়ি'), type: 'int', unit: 'count', min: 0, max: 5000, desc: 'Number of houses damaged, as reported', showIf: consented },
    { key: 'warning_received', label: l('Warning received', 'সতর্কবার্তা পেয়েছিলেন'), type: 'select', options: YESNO_UNK, desc: 'Whether a warning was received before flooding', showIf: consented },
    {
      key: 'warning_source',
      label: l('Warning source', 'সতর্কবার্তার উৎস'),
      type: 'multi',
      desc: 'Source of the warning',
      showIf: (d) => consented(d) && d.warning_received === 'yes',
      options: [o('mosque', 'Mosque announcement', 'মসজিদের মাইক'), o('up', 'Union Parishad', 'ইউনিয়ন পরিষদ'), o('bwdb', 'BWDB', 'বাপাউবো'), o('neighbours', 'Neighbours', 'প্রতিবেশী'), o('phone', 'Mobile phone', 'মোবাইল ফোন'), o('other', 'Other', 'অন্যান্য')],
    },
    { key: 'warning_lead_h', label: l('Warning lead time', 'সতর্কবার্তার আগাম সময়'), type: 'number', unit: 'h', min: 0, max: 72, step: 0.25, desc: 'Hours between warning and water arriving, as reported', showIf: (d) => consented(d) && d.warning_received === 'yes' },
    { key: 'earlier_failures', label: l('Earlier failures at this place', 'এই স্থানে আগের ভাঙন'), type: 'select', options: YESNO_UNK, section: l('Earlier failures', 'আগের ভাঙন'), desc: 'Whether the embankment failed here before', showIf: consented },
    { key: 'earlier_years', label: l('Years', 'বছর'), type: 'text', help: l('e.g. 2007; 2009; 2020', 'যেমন ২০০৭; ২০০৯; ২০২০'), desc: 'Years of earlier failures (semicolon separated)', showIf: (d) => consented(d) && d.earlier_failures === 'yes' },
    { key: 'earlier_months', label: l('Months', 'মাস'), type: 'text', desc: 'Months of earlier failures (semicolon separated, matching earlier_years)', showIf: (d) => consented(d) && d.earlier_failures === 'yes' },
    {
      key: 'earlier_cause',
      label: l('Tide or cyclone', 'জোয়ার না ঘূর্ণিঝড়'),
      type: 'multi',
      desc: 'Hydraulic cause of earlier failures',
      showIf: (d) => consented(d) && d.earlier_failures === 'yes',
      options: [o('spring_tide', 'Spring tide', 'ভরা কটালের জোয়ার'), o('cyclone', 'Cyclone surge', 'ঘূর্ণিঝড়ের জলোচ্ছ্বাস'), o('monsoon', 'Monsoon high water', 'বর্ষার উঁচু পানি'), o('other', 'Other', 'অন্যান্য')],
    },
    { key: 'earlier_cyclone_names', label: l('Cyclone names (if any)', 'ঘূর্ণিঝড়ের নাম (যদি থাকে)'), type: 'text', desc: 'Cyclones named by the respondent (e.g. Aila, Amphan)', showIf: (d) => consented(d) && d.earlier_failures === 'yes' },
    { key: 'repair_history', label: l('Repair history', 'মেরামতের ইতিহাস'), type: 'textarea', identifying: true, desc: 'Repair history in the respondent’s words (free text)', showIf: (d) => consented(d) && d.earlier_failures === 'yes' },
    { key: 'perceived_causes', label: l('Perceived causes', 'ধারণাকৃত কারণ'), type: 'textarea', identifying: true, section: l('Views', 'মতামত'), desc: 'Perceived causes of failure (free text)', showIf: consented },
    { key: 'suggestions', label: l('Suggestions', 'পরামর্শ'), type: 'textarea', identifying: true, desc: 'Respondent’s suggestions (free text)', showIf: consented },
  ],
};

// ------------------------------------------------------------------
// 8. Gher bunds
// ------------------------------------------------------------------
const BUND: FormDef = {
  code: 'BUND',
  sheet: 'S11_Bunds',
  title: l('Gher bunds and internal dikes', 'ঘেরের আইল ও অভ্যন্তরীণ বাঁধ'),
  short: l('Gher bund', 'ঘেরের আইল'),
  color: '#8d6e63',
  icon: '🧱',
  gps: 'required',
  fields: [
    { key: 'bund_id', label: l('Bund name / ID', 'আইলের নাম / আইডি'), type: 'text', desc: 'Surveyor’s name for the bund' },
    { key: 'line', label: l('Points along the bund', 'আইল বরাবর বিন্দু'), type: 'points', noColumn: true, desc: 'Points along the bund (exported to field_points.geojson as a line)' },
    { key: 'line_length_m', label: l('Surveyed length', 'জরিপকৃত দৈর্ঘ্য'), type: 'computed', unit: 'm', desc: 'Length of the surveyed line', method: 'Sum of great-circle segments', compute: (d) => ((d.line?.length ?? 0) >= 2 ? Math.round(polylineLengthM(d.line)) : null) },
    { key: 'crest_elev', label: l('Bund crest elevation (if surveyed)', 'আইলের ক্রেস্ট উচ্চতা (জরিপ হলে)'), type: 'number', unit: 'm', min: -10, max: 10, step: 0.001, desc: 'Bund crest elevation in crest_datum' },
    { key: 'crest_datum', label: l('Crest datum', 'ক্রেস্ট ডেটাম'), type: 'select', options: DATUM, required: true, desc: 'Datum of crest_elev', showIf: (d) => num(d.crest_elev) != null },
    { key: 'crest_method', label: l('Crest elevation method', 'ক্রেস্ট মাপার পদ্ধতি'), type: 'select', options: LEVEL_METHOD, required: true, desc: 'How crest_elev was obtained', showIf: (d) => num(d.crest_elev) != null },
    { key: 'crest_elev_msl', label: l('Bund crest (MSL)', 'আইলের ক্রেস্ট (MSL)'), type: 'computed', unit: 'm MSL', desc: 'Bund crest elevation, m MSL', compute: (d) => (num(d.crest_elev) == null ? null : toMsl(d.crest_elev, d.crest_datum ?? 'MSL')) },
    { key: 'height_above_gher_m', label: l('Height above gher bottom', 'ঘেরের তলা থেকে উচ্চতা'), type: 'number', unit: 'm', min: 0, max: 4, step: 0.01, required: true, desc: 'Height of the bund above the gher bottom', method: 'Tape / staff' },
    { key: 'width_m', label: l('Bund top width', 'আইলের উপরের প্রস্থ'), type: 'number', unit: 'm', min: 0.2, max: 10, step: 0.05, required: true, desc: 'Top width of the bund', method: 'Tape' },
    { key: 'overtopped_2025', label: l('Overtopped in March 2025', 'মার্চ ২০২৫ এ উপচে গিয়েছিল'), type: 'select', options: YESNO_UNK, required: true, desc: 'Whether the bund was overtopped during the March 2025 flood' },
    { key: 'overtopped_source', label: l('Overtopping information from', 'উপচে পড়ার তথ্যের উৎস'), type: 'select', desc: 'Source of overtopped_2025', showIf: (d) => d.overtopped_2025 === 'yes' || d.overtopped_2025 === 'no', options: [o('observed', 'Observed evidence', 'দেখা প্রমাণ'), o('local_report', 'Local report', 'স্থানীয়দের তথ্য')] },
  ],
};

// ------------------------------------------------------------------
// 9. Soil sample
// ------------------------------------------------------------------
const SOIL: FormDef = {
  code: 'SOIL',
  sheet: 'S12_Soil',
  title: l('Soil sample', 'মাটির নমুনা'),
  short: l('Soil sample', 'মাটির নমুনা'),
  color: '#5d4037',
  icon: '🧪',
  gps: 'required',
  fields: [
    { key: 'sample_id', label: l('Sample ID (on the bag)', 'নমুনা আইডি (ব্যাগে লেখা)'), type: 'text', required: true, desc: 'Sample ID printed on the bag' },
    { key: 'crest_record_id', label: l('Linked cross-section record', 'সংযুক্ত প্রস্থচ্ছেদ রেকর্ড'), type: 'text', desc: 'record_id of the S7 cross-section the sample belongs to, if any' },
    { key: 'depth_m', label: l('Depth', 'গভীরতা'), type: 'number', unit: 'm', min: 0, max: 10, step: 0.05, required: true, desc: 'Sample depth below surface', method: 'Tape' },
    {
      key: 'position',
      label: l('Position on embankment', 'বাঁধে অবস্থান'),
      type: 'select',
      required: true,
      desc: 'Position of the sample on the embankment',
      options: [o('crest', 'Crest', 'ক্রেস্ট'), o('slope_river', 'River-side slope', 'নদী-পাশের ঢাল'), o('slope_land', 'Land-side slope', 'ভূমি-পাশের ঢাল'), o('toe', 'Toe', 'পাদদেশ'), o('foundation', 'Foundation', 'ভিত্তি')],
    },
    { key: 'colour', label: l('Colour', 'রং'), type: 'text', required: true, section: l('Field description', 'মাঠ পর্যায়ের বিবরণ'), desc: 'Soil colour (field description)' },
    {
      key: 'texture',
      label: l('Texture', 'বুনট'),
      type: 'select',
      required: true,
      desc: 'Field texture by feel',
      method: 'Visual-manual (feel) test',
      options: [o('clay', 'Clay', 'কাদামাটি'), o('silty_clay', 'Silty clay', 'পলিমিশ্রিত কাদা'), o('silt', 'Silt', 'পলি'), o('sandy_silt', 'Sandy silt', 'বালুমিশ্রিত পলি'), o('sand', 'Sand', 'বালু'), o('organic', 'Organic / peat', 'জৈব / পিট')],
    },
    { key: 'moisture', label: l('Moisture', 'আর্দ্রতা'), type: 'select', required: true, desc: 'Field moisture state', options: [o('dry', 'Dry', 'শুকনা'), o('moist', 'Moist', 'আর্দ্র'), o('wet', 'Wet', 'ভেজা'), o('saturated', 'Saturated', 'সম্পৃক্ত')] },
    {
      key: 'tests_requested',
      label: l('Tests requested', 'অনুরোধকৃত পরীক্ষা'),
      type: 'multi',
      required: true,
      desc: 'Laboratory tests requested',
      options: [o('grain_size', 'Grain size', 'কণার আকার'), o('atterberg', 'Atterberg limits', 'অ্যাটারবার্গ সীমা'), o('moisture', 'Moisture content', 'আর্দ্রতার পরিমাণ'), o('density', 'Density', 'ঘনত্ব'), o('shear', 'Shear strength', 'শিয়ার শক্তি')],
    },
    { key: 'lab_name', label: l('Laboratory', 'পরীক্ষাগার'), type: 'text', section: l('Lab results (enter later)', 'পরীক্ষাগারের ফলাফল (পরে লিখুন)'), desc: 'Laboratory that tested the sample' },
    { key: 'lab_date', label: l('Test date', 'পরীক্ষার তারিখ'), type: 'date', desc: 'Date of the laboratory report' },
    { key: 'sand_pct', label: l('Sand', 'বালু'), type: 'number', unit: '%', min: 0, max: 100, step: 0.1, desc: 'Sand fraction by mass', method: 'Sieve / hydrometer analysis' },
    { key: 'silt_pct', label: l('Silt', 'পলি'), type: 'number', unit: '%', min: 0, max: 100, step: 0.1, desc: 'Silt fraction by mass', method: 'Hydrometer analysis' },
    { key: 'clay_pct', label: l('Clay', 'কাদা'), type: 'number', unit: '%', min: 0, max: 100, step: 0.1, desc: 'Clay fraction by mass', method: 'Hydrometer analysis' },
    { key: 'll_pct', label: l('Liquid limit', 'তরল সীমা'), type: 'number', unit: '%', min: 0, max: 200, step: 0.1, desc: 'Liquid limit' },
    { key: 'pl_pct', label: l('Plastic limit', 'প্লাস্টিক সীমা'), type: 'number', unit: '%', min: 0, max: 150, step: 0.1, desc: 'Plastic limit' },
    { key: 'pi_pct', label: l('Plasticity index', 'প্লাস্টিসিটি সূচক'), type: 'computed', unit: '%', desc: 'Plasticity index', method: 'll_pct − pl_pct', compute: (d) => (num(d.ll_pct) != null && num(d.pl_pct) != null ? Math.round((d.ll_pct - d.pl_pct) * 10) / 10 : null) },
    { key: 'w_pct', label: l('Moisture content', 'আর্দ্রতার পরিমাণ'), type: 'number', unit: '%', min: 0, max: 300, step: 0.1, desc: 'Natural moisture content (by dry mass)' },
    { key: 'bulk_density_kgm3', label: l('Bulk density', 'বাল্ক ঘনত্ব'), type: 'number', unit: 'kg/m³', min: 800, max: 2500, step: 1, desc: 'Bulk density' },
    { key: 'dry_density_kgm3', label: l('Dry density', 'শুষ্ক ঘনত্ব'), type: 'number', unit: 'kg/m³', min: 500, max: 2300, step: 1, desc: 'Dry density' },
    { key: 'cohesion_kpa', label: l('Cohesion', 'সংসক্তি'), type: 'number', unit: 'kPa', min: 0, max: 500, step: 0.1, desc: 'Cohesion c' },
    { key: 'friction_deg', label: l('Friction angle', 'ঘর্ষণ কোণ'), type: 'number', unit: '°', min: 0, max: 50, step: 0.1, desc: 'Angle of internal friction φ' },
    { key: 'shear_test', label: l('Shear test type', 'শিয়ার পরীক্ষার ধরন'), type: 'text', desc: 'Shear test type (e.g. direct shear, UU triaxial)' },
    { key: 'uscs', label: l('USCS class', 'USCS শ্রেণি'), type: 'text', desc: 'Unified Soil Classification System class' },
  ],
};

// ------------------------------------------------------------------
// 10. Inventory site verification
// ------------------------------------------------------------------
const INV: FormDef = {
  code: 'INV',
  sheet: 'S13_InventoryVerification',
  title: l('Inventory site verification', 'তালিকাভুক্ত স্থান যাচাই'),
  short: l('Verify inventory', 'তালিকা যাচাই'),
  color: '#ad1457',
  icon: '✅',
  gps: 'required',
  photoKinds: [o('repair', 'Visible repair', 'দৃশ্যমান মেরামত'), o('signboard', 'Signboard', 'সাইনবোর্ড'), o('site', 'Site', 'স্থান'), o('other', 'Other', 'অন্যান্য')],
  fields: [
    { key: 'inventory_id', label: l('Inventory record', 'তালিকার রেকর্ড'), type: 'inventory', required: true, desc: 'ID in Breach_Inventory_Satkhira_v2 (B01–B45)' },
    { key: 'inv_orig_lat', label: l('Original latitude', 'মূল অক্ষাংশ'), type: 'computed', unit: '°', desc: 'Latitude in the inventory before verification (blank if the inventory had none)', compute: (d) => d.inv_orig_lat ?? null },
    { key: 'inv_orig_lon', label: l('Original longitude', 'মূল দ্রাঘিমাংশ'), type: 'computed', unit: '°', desc: 'Longitude in the inventory before verification', compute: (d) => d.inv_orig_lon ?? null },
    {
      key: 'shift_m',
      label: l('Shift from inventory position', 'তালিকার অবস্থান থেকে সরণ'),
      type: 'computed',
      unit: 'm',
      desc: 'Distance from the original inventory position to the verified GPS position',
      method: 'Great-circle distance',
      compute: (d, ctx) => (ctx.gps && num(d.inv_orig_lat) != null ? Math.round(distanceM(ctx.gps, { lat: d.inv_orig_lat, lon: d.inv_orig_lon })) : null),
    },
    {
      key: 'position_action',
      label: l('Position', 'অবস্থান'),
      type: 'select',
      required: true,
      desc: 'Whether the GPS position confirms or corrects the inventory position',
      options: [o('confirmed', 'Confirmed (same place)', 'নিশ্চিত (একই স্থান)'), o('corrected', 'Corrected (new position)', 'সংশোধিত (নতুন অবস্থান)'), o('not_found', 'Not found', 'পাওয়া যায়নি')],
    },
    { key: 'chainage_km', label: l('Chainage', 'চেইনেজ'), type: 'number', unit: 'km', min: 0, max: 300, step: 0.001, desc: 'Chainage of the failure site along the embankment, entered manually' },
    {
      key: 'evidence',
      label: l('Evidence', 'প্রমাণ'),
      type: 'multi',
      required: true,
      desc: 'Evidence found at the site',
      options: [o('visible_repair', 'Visible repair', 'দৃশ্যমান মেরামত'), o('local_confirmation', 'Local confirmation', 'স্থানীয়দের নিশ্চিতকরণ'), o('signboard', 'Signboard', 'সাইনবোর্ড'), o('scour_pond', 'Scour pond / old breach channel', 'ভাঙনের পুকুর / পুরনো খাল'), o('none', 'None', 'কিছু না')],
    },
    {
      key: 'location_quality',
      label: l('New location quality', 'নতুন অবস্থানের মান'),
      type: 'select',
      required: true,
      desc: 'Location quality code after verification',
      options: [o('SURVEYED', 'Surveyed on site', 'স্থানে জরিপকৃত'), o('LOCAL_CONFIRMED', 'Confirmed by locals', 'স্থানীয়দের দ্বারা নিশ্চিত'), o('NOT_FOUND', 'Not found', 'পাওয়া যায়নি')],
    },
    { key: 'failure_year_confirmed', label: l('Failure year/date confirmed', 'ভাঙনের বছর/তারিখ নিশ্চিত'), type: 'select', options: YESNO_UNK, desc: 'Whether locals confirmed the failure date in the inventory' },
  ],
};

// ------------------------------------------------------------------
// 11. Water level
// ------------------------------------------------------------------
const WL: FormDef = {
  code: 'WL',
  sheet: 'S14_WaterLevel',
  title: l('Water level observation', 'পানির স্তর পর্যবেক্ষণ'),
  short: l('Water level', 'পানির স্তর'),
  color: '#0277bd',
  icon: '💧',
  gps: 'required',
  fields: [
    { key: 'gauge_id', label: l('Gauge ID', 'গেজ আইডি'), type: 'text', required: true, desc: 'Staff gauge or temporary gauge ID' },
    { key: 'gauge_type', label: l('Gauge type', 'গেজের ধরন'), type: 'select', required: true, desc: 'Permanent staff gauge or temporary gauge', options: [o('staff', 'Staff gauge (permanent)', 'স্টাফ গেজ (স্থায়ী)'), o('temporary', 'Temporary gauge', 'অস্থায়ী গেজ')] },
    { key: 'obs_date', label: l('Date', 'তারিখ'), type: 'date', required: true, desc: 'Observation date (local)' },
    { key: 'obs_time', label: l('Time', 'সময়'), type: 'time', required: true, desc: 'Observation time, local (UTC+06:00)' },
    { key: 'reading_m', label: l('Reading', 'রিডিং'), type: 'number', unit: 'm', min: -1, max: 10, step: 0.005, required: true, desc: 'Gauge reading', method: 'Read from staff' },
    { key: 'gauge_zero', label: l('Gauge zero elevation', 'গেজ শূন্যের উচ্চতা'), type: 'number', unit: 'm', min: -10, max: 10, step: 0.001, required: true, desc: 'Elevation of the gauge zero in gauge_zero_datum' },
    { key: 'gauge_zero_datum', label: l('Gauge zero datum', 'গেজ শূন্য ডেটাম'), type: 'select', options: DATUM, required: true, desc: 'Datum of gauge_zero' },
    { key: 'gauge_zero_source', label: l('Gauge zero from', 'গেজ শূন্যের উৎস'), type: 'text', desc: 'How the gauge zero was established (levelled from benchmark, BWDB value, …)' },
    {
      key: 'wl_msl',
      label: l('Water level', 'পানির স্তর'),
      type: 'computed',
      unit: 'm MSL',
      desc: 'Water level',
      method: 'gauge zero (m MSL) + reading',
      compute: (d) => (num(d.gauge_zero) == null || num(d.reading_m) == null ? null : r3(toMsl(d.gauge_zero, d.gauge_zero_datum ?? 'MSL') + d.reading_m)),
    },
    {
      key: 'tide_phase',
      label: l('High or low water', 'জোয়ার না ভাটা'),
      type: 'select',
      required: true,
      desc: 'Tide phase at the reading',
      options: [o('high', 'High water', 'পূর্ণ জোয়ার'), o('low', 'Low water', 'পূর্ণ ভাটা'), o('rising', 'Rising', 'জোয়ার আসছে'), o('falling', 'Falling', 'ভাটা চলছে')],
    },
    {
      key: 'sw26_same_day_max',
      label: l('SW26 daily max (same date)', 'SW26 দৈনিক সর্বোচ্চ (একই তারিখ)'),
      type: 'computed',
      unit: 'm MSL',
      desc: 'Daily maximum at BWDB gauge SW26 on obs_date (only for 2022–2025)',
      method: 'Lookup in BWDB SW26 Daily High-Low (Tidal)',
      compute: (d, ctx) => (d.obs_date && ctx.sw26?.[d.obs_date] ? ctx.sw26[d.obs_date].max : null),
    },
  ],
};

export const FORMS: FormDef[] = [SESSION, BM, CREST, BREACH, FLOOD, DEPTH, INT, BUND, SOIL, INV, WL];
export const FORM_BY_CODE = Object.fromEntries(FORMS.map((f) => [f.code, f])) as Record<FormCode, FormDef>;

export function visibleFields(form: FormDef, d: Data): Field[] {
  return form.fields.filter((f) => !f.showIf || f.showIf(d));
}

/** Recompute all computed fields; hidden computed fields are cleared. */
export function applyComputed(form: FormDef, d: Data, ctx: import('./types').ComputeCtx): Data {
  const out = { ...d };
  for (const f of form.fields) {
    if (f.type !== 'computed' || !f.compute) continue;
    const vis = !f.showIf || f.showIf(out);
    try {
      out[f.key] = vis ? f.compute(out, ctx) ?? null : null;
    } catch {
      out[f.key] = null;
    }
  }
  return out;
}
