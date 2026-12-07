import type { FormDef, Rec } from './types';
import { visibleFields } from './forms';

export interface Validation {
  missing: string[]; // labels
  range: { key: string; label: string; value: number; min?: number; max?: number; unit?: string }[];
  gps: 'missing' | 'override_needed' | null;
  quality_reason_missing: boolean;
}

const empty = (v: any) => v == null || v === '' || (Array.isArray(v) && v.length === 0);

export function validate(form: FormDef, rec: Rec, threshold: number, tl: (x: any) => string): Validation {
  const d = rec.data;
  const fields = visibleFields(form, d);
  const missing: string[] = [];
  const range: Validation['range'] = [];
  // Interview: if consent is not "yes", only consent fields count.
  const consentStop = form.code === 'INT' && d.consent_given !== 'yes';
  for (const f of fields) {
    if (f.type === 'computed' || f.type === 'profile' || f.type === 'consent') continue;
    if (consentStop && f.key !== 'consent_given') continue;
    if (f.required && empty(d[f.key])) missing.push(tl(f.label));
    const v = d[f.key];
    if ((f.type === 'number' || f.type === 'int') && typeof v === 'number') {
      if ((f.min != null && v < f.min) || (f.max != null && v > f.max)) range.push({ key: f.key, label: tl(f.label), value: v, min: f.min, max: f.max, unit: f.unit });
    }
  }
  let gps: Validation['gps'] = null;
  if (form.gps === 'required' && !consentStop && !rec.gps) gps = 'missing';
  if (rec.gps && rec.gps.acc_m > threshold && !rec.gps.override_reason.trim()) gps = 'override_needed';
  return { missing, range, gps, quality_reason_missing: rec.quality_flag !== 'good' && !rec.quality_reason.trim() };
}
