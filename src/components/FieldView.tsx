import { useT } from '../i18n';
import { Chips, NumberInput, YesNo } from './inputs';
import { BenchmarkPicker, ConsentBlock, InventoryPicker, LevelTable, PointsWidget, ProfileChart, RtkTable, TeamPicker, TrackWidget } from './widgets';
import type { ComputeCtx, Data, Field } from '../types';
import type { Refs } from '../refs';

function fmt(v: any) {
  if (v == null || v === '') return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000);
  return String(v);
}

export function FieldView({ field: f, data, refs, onPatch }: { field: Field; data: Data; ctx: ComputeCtx; refs: Refs | null; onPatch: (p: Data) => void }) {
  const { tl } = useT();
  const v = data[f.key];
  const set = (x: any) => onPatch({ [f.key]: x });
  const outOfRange = typeof v === 'number' && ((f.min != null && v < f.min) || (f.max != null && v > f.max));
  const label = (
    <span className="lbl">
      {tl(f.label)} {f.unit && <span className="unit">[{f.unit}]</span>} {f.required && <span className="req">*</span>}
    </span>
  );

  let input: React.ReactNode;
  switch (f.type) {
    case 'text':
      input = <input value={v ?? ''} onChange={(e) => set(e.target.value)} />;
      break;
    case 'textarea':
      input = <textarea rows={3} value={v ?? ''} onChange={(e) => set(e.target.value)} />;
      break;
    case 'number':
    case 'int':
      input = (
        <div className="numrow">
          <NumberInput value={v} onChange={set} step={f.step} int={f.type === 'int'} className={outOfRange ? 'oor' : ''} />
          {f.unit && <span className="unit-box">{f.unit}</span>}
        </div>
      );
      break;
    case 'select':
      input =
        (f.options?.length ?? 0) <= 8 ? (
          <Chips options={f.options!} value={v} onChange={set} />
        ) : (
          <select value={v ?? ''} onChange={(e) => set(e.target.value || null)}>
            <option value="">—</option>
            {f.options!.map((o) => (
              <option key={o.v} value={o.v}>
                {tl(o.l)}
              </option>
            ))}
          </select>
        );
      break;
    case 'multi':
      input = <Chips multi options={f.options!} value={v} onChange={set} />;
      break;
    case 'yesno':
      input = <YesNo value={v} onChange={set} />;
      break;
    case 'date':
      input = <input type="date" value={v ?? ''} onChange={(e) => set(e.target.value || null)} />;
      break;
    case 'time':
      input = <input type="time" value={v ?? ''} onChange={(e) => set(e.target.value || null)} />;
      break;
    case 'computed':
      return (
        <>
          {f.section && <h3 className="section">{tl(f.section)}</h3>}
          <div className="field computed">
            <span className="lbl">
              = {tl(f.label)} {f.unit && <span className="unit">[{f.unit}]</span>}
            </span>
            <span className="val mono">{fmt(v)}</span>
          </div>
        </>
      );
    case 'team':
      input = <TeamPicker value={v} onChange={set} />;
      break;
    case 'consent':
      return <ConsentBlock />;
    case 'levels':
      input = <LevelTable value={v} onChange={set} />;
      break;
    case 'rtk':
      input = <RtkTable value={v} onChange={set} />;
      break;
    case 'profile':
      return (
        <div className="field">
          {label}
          <ProfileChart data={data} />
        </div>
      );
    case 'track':
      input = <TrackWidget value={v} onChange={set} />;
      break;
    case 'points':
      input = <PointsWidget value={v} onChange={set} />;
      break;
    case 'inventory':
      input = <InventoryPicker refs={refs} value={v} onPick={(id, lat, lon) => onPatch({ [f.key]: id, inv_orig_lat: lat, inv_orig_lon: lon })} />;
      break;
    case 'benchmark':
      input = <BenchmarkPicker value={v} onPick={onPatch} />;
      break;
  }
  return (
    <>
      {f.section && <h3 className="section">{tl(f.section)}</h3>}
      <div className={`field ${outOfRange ? 'has-oor' : ''}`}>
        {label}
        {input}
        {f.help && <span className="hint">{tl(f.help)}</span>}
        {outOfRange && (
          <span className="hint warn">
            ⚠ usual range {f.min} – {f.max} {f.unit}
          </span>
        )}
      </div>
    </>
  );
}
