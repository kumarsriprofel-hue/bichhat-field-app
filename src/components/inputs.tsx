import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import type { Option } from '../types';

/** Numeric input that keeps the typed text (so "-", "0." work) and reports a number or null. */
export function NumberInput({ value, onChange, step, className, placeholder, int }: { value: number | null | undefined; onChange: (v: number | null) => void; step?: number; className?: string; placeholder?: string; int?: boolean }) {
  const [txt, setTxt] = useState(value == null ? '' : String(value));
  useEffect(() => {
    const cur = txt.trim() === '' ? null : Number(txt.replace(',', '.'));
    if (cur !== (value ?? null)) setTxt(value == null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className={className}
      type="text"
      inputMode={int ? 'numeric' : 'decimal'}
      placeholder={placeholder}
      value={txt}
      data-step={step}
      onChange={(e) => {
        const s = e.target.value.replace(',', '.');
        if (!/^-?\d*\.?\d*$/.test(s)) return;
        setTxt(s);
        if (s === '' || s === '-' || s === '.' || s === '-.') onChange(null);
        else {
          const n = Number(s);
          onChange(Number.isFinite(n) ? (int ? Math.trunc(n) : n) : null);
        }
      }}
    />
  );
}

export function Chips({ options, value, onChange, multi }: { options: Option[]; value: any; onChange: (v: any) => void; multi?: boolean }) {
  const { tl } = useT();
  const arr: string[] = multi ? (Array.isArray(value) ? value : []) : [];
  return (
    <div className="chips">
      {options.map((o) => {
        const on = multi ? arr.includes(o.v) : value === o.v;
        return (
          <button
            type="button"
            key={o.v}
            className={`chip ${on ? 'on' : ''}`}
            onClick={() => {
              if (multi) onChange(on ? arr.filter((x) => x !== o.v) : [...arr, o.v]);
              else onChange(on ? null : o.v);
            }}
          >
            {tl(o.l)}
          </button>
        );
      })}
    </div>
  );
}

export function YesNo({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const { t } = useT();
  return (
    <div className="chips">
      <button type="button" className={`chip big ${value === 'yes' ? 'on' : ''}`} onClick={() => onChange(value === 'yes' ? null : 'yes')}>
        {t('yes')}
      </button>
      <button type="button" className={`chip big ${value === 'no' ? 'on' : ''}`} onClick={() => onChange(value === 'no' ? null : 'no')}>
        {t('no')}
      </button>
    </div>
  );
}

export function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

/** Promise-based prompt/confirm without window.prompt (which some PWAs block). */
export function useDialog() {
  const [dlg, setDlg] = useState<null | { msg: React.ReactNode; input?: boolean; resolve: (v: string | boolean | null) => void; okLabel?: string }>(null);
  const [val, setVal] = useState('');
  const { t } = useT();
  const ask = (msg: React.ReactNode, okLabel?: string) => new Promise<boolean>((resolve) => setDlg({ msg, resolve: (v) => resolve(!!v), okLabel }));
  const promptText = (msg: React.ReactNode) =>
    new Promise<string | null>((resolve) => {
      setVal('');
      setDlg({ msg, input: true, resolve: (v) => resolve(typeof v === 'string' ? v : null) });
    });
  const node = dlg ? (
    <Modal onClose={() => (dlg.resolve(null), setDlg(null))}>
      <div className="dlg-msg">{dlg.msg}</div>
      {dlg.input && <textarea autoFocus value={val} onChange={(e) => setVal(e.target.value)} rows={3} />}
      <div className="row end">
        <button className="btn" onClick={() => (dlg.resolve(null), setDlg(null))}>
          {t('cancel')}
        </button>
        <button
          className="btn primary"
          disabled={dlg.input && !val.trim()}
          onClick={() => {
            dlg.resolve(dlg.input ? val.trim() : true);
            setDlg(null);
          }}
        >
          {dlg.okLabel ?? t('ok')}
        </button>
      </div>
    </Modal>
  ) : null;
  return { ask, promptText, node };
}
