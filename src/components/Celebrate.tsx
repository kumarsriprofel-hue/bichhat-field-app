import { useEffect, useState } from 'react';
import { bnNum, useT } from '../i18n';

/** Fire after a record is saved: shows a short "well done" toast with a burst of confetti. */
export function celebrateSave(todayCount: number) {
  window.dispatchEvent(new CustomEvent('bichhat:saved', { detail: todayCount }));
}

const COLORS = ['#d64531', '#0b5d4b', '#2b8cc4', '#ffd166', '#7cb342', '#f08a24'];

export function Celebrate() {
  const { t, lang } = useT();
  const [n, setN] = useState<number | null>(null);
  const [key, setKey] = useState(0);
  useEffect(() => {
    let timer = 0;
    const on = (e: Event) => {
      setN((e as CustomEvent<number>).detail);
      setKey((k) => k + 1);
      clearTimeout(timer);
      timer = window.setTimeout(() => setN(null), 2600);
    };
    window.addEventListener('bichhat:saved', on);
    return () => (window.removeEventListener('bichhat:saved', on), clearTimeout(timer));
  }, []);
  if (n == null) return null;
  return (
    <div className="celebrate" key={key} aria-live="polite">
      <div className="confetti" aria-hidden="true">
        {Array.from({ length: 18 }, (_, i) => (
          <i key={i} style={{ '--x': `${(i * 37) % 100}%`, '--d': `${(i % 6) * 60}ms`, '--r': `${(i * 47) % 360}deg`, background: COLORS[i % COLORS.length] } as React.CSSProperties} />
        ))}
      </div>
      <div className="toast">
        <span className="toast-ico">🎉</span>
        <span>
          <b>{t('well_done')}</b>
          <br />
          {t('saved_today_n').replace('{n}', bnNum(n, lang))}
        </span>
      </div>
    </div>
  );
}
