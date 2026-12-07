import type { Settings } from '../db';
import type { Rec } from '../types';
import { DESIGN_CREST_MSL, DUPLICATE_RADIUS_M, FAILURE_LEVEL_MSL, PWD_MSL_OFFSET_M, SW26_MAX_MSL, BIGHA_M2_STANDARD } from '../lib/constants';

const NR = '[not recorded in the session data]';
const uniq = (xs: any[]) => [...new Set(xs.filter((x) => x != null && String(x).trim() !== '').map((x) => String(x).trim()))];
const list = (xs: string[]) => (xs.length ? xs.join('; ') : NR);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/**
 * Methods text built only from what is stored in the records. Anything not recorded is marked
 * as such so the authors can fill it in; nothing is assumed.
 */
export function buildMethods(recs: Rec[], s: Settings, x: { photos: number; anonymise: boolean; exactInterviewLocations: boolean }): string {
  const by = (c: string) => recs.filter((r) => r.form === c);
  const sessions = by('SESSION');
  const dates = uniq(sessions.map((r) => r.data.session_date)).sort();
  const allDates = uniq(recs.map((r) => r.local_date)).sort();
  const teamSize = uniq(sessions.flatMap((r) => r.data.team_members ?? [])).length;
  const crest = by('CREST');
  const lvl = crest.filter((r) => r.data.method === 'AUTO_LEVEL');
  const rtk = crest.filter((r) => r.data.method === 'RTK');
  const hh = crest.filter((r) => r.data.method === 'HANDHELD');
  const lvlOk = lvl.filter((r) => r.data.level_check_ok === 'yes').length;
  const rtkFixed = rtk.reduce((a, r) => a + (r.data.rtk_n_fixed ?? 0), 0);
  const rtkFloat = rtk.reduce((a, r) => a + (r.data.rtk_n_float ?? 0), 0);
  const withGps = recs.filter((r) => r.gps);
  const accMed = median(withGps.map((r) => r.gps!.acc_m));
  const averaged = withGps.filter((r) => r.gps!.avg_n > 1);
  const overrides = withGps.filter((r) => r.gps!.override_reason);
  const bms = by('BM');
  const sessBm = uniq(sessions.map((r) => (r.data.bm_id ? `${r.data.bm_id}${r.data.bm_elev != null ? ` (${r.data.bm_elev} m ${r.data.bm_datum ?? ''})` : ''}` : null)));
  const ints = by('INT');
  const intYes = ints.filter((r) => r.data.consent_given === 'yes');
  const bighaSizes = uniq(intYes.map((r) => r.data.bigha_size_m2));
  const inv = by('INV');
  const invIds = uniq(inv.map((r) => r.data.inventory_id));
  const invQ = (c: string) => uniq(inv.filter((r) => r.data.location_quality === c).map((r) => r.data.inventory_id)).length;
  const flood = by('FLOOD');
  const tracks = flood.filter((r) => r.data.kind === 'TRACK');
  const crestVals = crest.map((r) => r.data.crest_elev_msl).filter((v): v is number => typeof v === 'number');

  const L: string[] = [];
  L.push('# Field survey methods (generated from the field records)');
  L.push('');
  L.push('_Generated automatically by the Bichhat field app from the stored session and record data. Text in [square brackets] marks information that was not recorded and must be completed by the authors. Check every number against the supplementary tables before pasting._');
  L.push('');
  L.push('## Survey campaign');
  L.push('');
  L.push(
    `Fieldwork was carried out on ${dates.length ? `${dates.length} day(s) between ${dates[0]} and ${dates[dates.length - 1]}` : allDates.length ? `${allDates.length} day(s) between ${allDates[0]} and ${allDates[allDates.length - 1]} ${'[no session records]'}` : NR} in Assasuni and Shyamnagar upazilas, Satkhira, by a team of ${teamSize || NR} people working with ${uniq(recs.map((r) => r.device_id)).length} phone(s). ` +
      `Data were collected offline with a purpose-built progressive web app (Bichhat Field Survey) that stores every record locally on the phone, keeps a full edit history and never deletes records (erroneous records are marked void with a reason). ` +
      `In total ${recs.length} records were saved (${sessions.length} sessions, ${bms.length} benchmarks, ${crest.length} embankment cross-sections, ${by('BREACH').length} breach-geometry records, ${flood.length} flood-boundary records, ${by('DEPTH').length} high-water marks, ${ints.length} interviews, ${by('BUND').length} gher bunds, ${by('SOIL').length} soil samples, ${inv.length} inventory verifications and ${by('WL').length} water-level readings), with ${x.photos} photographs.`,
  );
  L.push('');
  L.push('## Equipment');
  L.push('');
  L.push(`- RTK GNSS: ${list(uniq(sessions.map((r) => r.data.rtk_model)))}${uniq(sessions.map((r) => r.data.rtk_correction)).length ? ` (corrections: ${list(uniq(sessions.map((r) => r.data.rtk_correction)))})` : ''}`);
  L.push(`- Automatic level: ${list(uniq(sessions.map((r) => r.data.level_model)))}`);
  L.push(`- Levelling staff: ${list(uniq(sessions.map((r) => r.data.staff)))}`);
  L.push(`- Measuring tape: ${list(uniq(sessions.map((r) => r.data.tape)))}`);
  L.push(`- Handheld GNSS / phones for positions: ${list(uniq(sessions.map((r) => r.data.handheld_gps_model)))}`);
  L.push('');
  L.push('## Positions and accuracy');
  L.push('');
  L.push(
    `Horizontal positions were recorded in WGS 84 (EPSG:4326) with 7 decimal places and transformed to UTM zone 45N (EPSG:32645). ` +
      `A position was accepted only if the horizontal accuracy reported by the phone was ≤ ${s.gps_threshold_m} m (threshold set in the app at export time); otherwise the surveyor had to type a reason (${overrides.length} record(s)). ` +
      `${averaged.length} position(s) were averaged over about 30 s of fixes. The median reported accuracy of all positions was ${accMed != null ? `${accMed.toFixed(1)} m` : NR}. ` +
      `GPS altitude from phones was stored but flagged as unreliable and never used as elevation. ` +
      `Each record was linked automatically to the nearest of the 885 embankment reaches of the susceptibility model and to the nearest record of the breach inventory, and its distance from the Bichhat breach (${'22.4134311'} N, ${'89.2151655'} E) was computed. ` +
      `Possible duplicates (same form, same day, within ${DUPLICATE_RADIUS_M} m) were flagged to the surveyor before saving.`,
  );
  L.push('');
  L.push('## Vertical datum and benchmarks');
  L.push('');
  L.push(`All elevations are reported in m above mean sea level (MSL). Values referred to the Public Works Datum (PWD) were converted with MSL = PWD − ${PWD_MSL_OFFSET_M} m; both values are stored.`);
  if (bms.length) {
    L.push('');
    L.push('Benchmarks surveyed or used:');
    L.push('');
    for (const b of bms) L.push(`- ${b.data.bm_id}: ${b.data.elev} m ${b.data.datum} (= ${b.data.elev_msl} m MSL), source ${b.data.elev_source === 'OTHER' ? b.data.elev_source_other : b.data.elev_source}${b.data.elev_doc_ref ? `, ${b.data.elev_doc_ref}` : ''}`);
  }
  if (sessBm.length) L.push(`\nBenchmarks named in the session records: ${sessBm.join('; ')}.`);
  if (!bms.length && !sessBm.length) L.push(`\nBenchmarks: ${NR}`);
  L.push('');
  L.push('## Embankment cross-sections');
  L.push('');
  L.push(
    `${crest.length} cross-section(s) were surveyed to test the design crest level of ${DESIGN_CREST_MSL} m MSL (4.27 m PWD): ${lvl.length} by automatic level, ${rtk.length} by RTK GNSS and ${hh.length} located by handheld GPS only. ` +
      `Points were taken at the river-side toe, river-side slope, river-side crest edge, crest centre, land-side crest edge, land-side slope, land-side toe and the ground or gher level behind the embankment, with horizontal offsets measured along the section. ` +
      (lvl.length ? `Levelling was reduced by the height-of-instrument method starting from a backsight on a benchmark; the arithmetic check ΣBS − ΣFS = last RL − first RL was satisfied in ${lvlOk} of ${lvl.length} levelled section(s). ` : '') +
      (rtk.length ? `RTK points: ${rtkFixed} with a fixed and ${rtkFloat} with a float solution. ` : '') +
      `Crest elevation was taken as the crest-centre point (or the higher crest edge where no centre point was taken); crest width as the horizontal distance between the crest edges; side slopes as horizontal distance over height between toe and crest edge (1:x); embankment height as crest minus the land-side ground. ` +
      `Freeboard was computed against ${FAILURE_LEVEL_MSL} m MSL (water level at BWDB gauge SW26 on 31 March 2025) and ${SW26_MAX_MSL} m MSL (SW26 maximum 2022–2025).` +
      (crestVals.length ? ` Surveyed crest elevations ranged from ${Math.min(...crestVals).toFixed(2)} to ${Math.max(...crestVals).toFixed(2)} m MSL (mean ${(crestVals.reduce((a, b) => a + b, 0) / crestVals.length).toFixed(2)} m MSL, n = ${crestVals.length}).` : ''),
  );
  L.push('');
  L.push('A visual condition checklist (cracks, slips, seepage or piping, rat or crab holes, toe and bank erosion, revetment, vegetation, recent repairs, crest use) and a visual soil description were recorded at each section.');
  L.push('');
  L.push('## Breach geometry, flood extent and high-water marks');
  L.push('');
  L.push(
    `Breach top and bottom widths, bottom elevation and scour depth were measured at ${by('BREACH').length} breach site(s); the orientation of each breach was derived from GPS traces walked along both breach ends. ` +
      `The flood boundary was walked with GPS track logging (one point every 5 s, accuracy stored per point; ${tracks.length} track(s), ${tracks.filter((r) => r.data.track_closed === 'yes').length} closed into polygons whose area was computed on UTM 45N coordinates) and supplemented by ${flood.length - tracks.length} single boundary point(s) classified by source (observed mark, local report or surveyor's judgement). ` +
      `${by('DEPTH').length} high-water mark(s) were measured with a tape above local ground; where the ground was levelled, the maximum water level was computed as ground elevation plus mark height.`,
  );
  L.push('');
  L.push('## Interviews');
  L.push('');
  L.push(
    `${ints.length} household or key-informant interview(s) were attempted; consent was given in ${intYes.length} and refused in ${ints.length - intYes.length}. The consent statement was read in Bangla before any question; no names or phone numbers were stored with the answers, which are identified only by an anonymous respondent code. [Ethics approval: committee, reference number and date to be added by the authors.] ` +
      `Areas reported in bigha were converted to m² with the local bigha size confirmed with each respondent (standard 1 bigha = ${BIGHA_M2_STANDARD} m²; sizes recorded: ${bighaSizes.length ? bighaSizes.join(', ') + ' m²' : NR}). ` +
      (x.anonymise ? `In the published data, interview free text and interview photographs are withheld${x.exactInterviewLocations ? '' : ', and interview locations are rounded to about 100 m'}.` : 'The published data include the interview free text.'),
  );
  L.push('');
  L.push('## Verification of the breach inventory');
  L.push('');
  L.push(
    `${invIds.length} of the 45 records of the breach inventory were visited. ${invQ('SURVEYED')} were surveyed on site, ${invQ('LOCAL_CONFIRMED')} confirmed by local residents and ${invQ('NOT_FOUND')} could not be found; positions were confirmed or corrected with GPS and the evidence (visible repair, local confirmation, signboard) recorded.`,
  );
  if (by('WL').length) {
    L.push('');
    L.push('## Water levels');
    L.push('');
    L.push(`${by('WL').length} water-level reading(s) were taken at staff or temporary gauges; water level = gauge-zero elevation (m MSL) + reading.`);
  }
  if (by('SOIL').length) {
    L.push('');
    L.push('## Soil samples');
    L.push('');
    L.push(`${by('SOIL').length} soil sample(s) were taken from the embankment and described in the field (colour, texture, moisture). Laboratory tests: [laboratory and standards to be added by the authors].`);
  }
  L.push('');
  L.push('## Quality control');
  L.push('');
  L.push(
    `Required fields could not be skipped; numeric entries outside plausible ranges required confirmation; units are SI throughout. Each record carries a quality flag (good / check / doubtful): ${recs.filter((r) => r.quality_flag === 'check').length} record(s) were flagged "check" and ${recs.filter((r) => r.quality_flag === 'doubtful').length} "doubtful" (listed in export_log.txt). Data from all phones were merged by record ID, and every exported file is listed with its SHA-256 checksum.`,
  );
  L.push('');
  return L.join('\n');
}
