import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { DEFAULT_SETTINGS, getSettings, requestPersistence, setSetting, Settings } from './db';
import { LangCtx, useT } from './i18n';
import { navigate, SettingsCtx } from './hooks';
import { Home, NewRecord } from './screens/Home';
import { RecordEdit } from './screens/RecordEdit';
import { RecordList, Summary } from './screens/Lists';
import { MapScreen } from './screens/MapScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { Guide } from './screens/Guide';

function useRoute() {
  const [h, setH] = useState(location.hash.slice(1) || '/');
  useEffect(() => {
    const on = () => {
      setH(location.hash.slice(1) || '/');
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return h;
}

export default function App() {
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    getSettings().then(setS);
    requestPersistence();
  }, []);
  if (!s) return null;
  const update = async (p: Partial<Settings>) => {
    // Update the screen first (controlled inputs), then persist.
    setS((cur) => ({ ...(cur ?? DEFAULT_SETTINGS), ...p }));
    for (const [k, v] of Object.entries(p)) await setSetting(k as keyof Settings, v as any);
  };
  return (
    <SettingsCtx.Provider value={{ s, update }}>
      <LangCtx.Provider value={s.lang}>
        <Shell demo={s.demo_mode} />
      </LangCtx.Provider>
    </SettingsCtx.Provider>
  );
}

function Shell({ demo }: { demo: boolean }) {
  const { t } = useT();
  const route = useRoute();
  const [online, setOnline] = useState(navigator.onLine);
  const {
    needRefresh: [needRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW();
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => (window.removeEventListener('online', on), window.removeEventListener('offline', on));
  }, []);
  useEffect(() => {
    if (offlineReady) setTimeout(() => setOfflineReady(false), 4000);
  }, [offlineReady]);

  let screen: React.ReactNode;
  const [, top, arg] = route.split('/');
  switch (top) {
    case 'new':
      screen = <NewRecord />;
      break;
    case 'rec':
      screen = <RecordEdit key={arg} id={decodeURIComponent(arg)} />;
      break;
    case 'map':
      screen = <MapScreen />;
      break;
    case 'records':
      screen = <RecordList />;
      break;
    case 'summary':
      screen = <Summary />;
      break;
    case 'settings':
      screen = <SettingsScreen />;
      break;
    case 'guide':
      screen = <Guide />;
      break;
    default:
      screen = <Home />;
  }
  const tabs: [string, string, string][] = [
    ['/', '🏠', t('home')],
    ['/map', '🗺', t('map')],
    ['/records', '📋', t('records')],
    ['/summary', '📊', t('summary')],
    ['/settings', '⚙', t('settings')],
  ];
  const active = '/' + (top ?? '');
  return (
    <div className={`app ${demo ? 'is-demo' : ''}`}>
      <header className="topbar">
        <span className="brand" onClick={() => navigate('/')}>
          {t('app')}
        </span>
        <span className={`net ${online ? 'on' : 'off'}`}>{online ? '● online' : '○ offline'}</span>
      </header>
      {demo && <div className="demo-banner">{t('demo_banner')}</div>}
      {needRefresh && (
        <div className="okmsg row">
          {t('update_ready')}{' '}
          <button className="btn primary" onClick={() => updateServiceWorker(true)}>
            {t('reload')}
          </button>
        </div>
      )}
      {offlineReady && <div className="okmsg">{t('offline_ready')}</div>}
      <main>{screen}</main>
      <nav className="tabbar">
        {tabs.map(([p, ico, label]) => (
          <button key={p} className={active === p || (p === '/' && (active === '/new' || active === '/rec')) ? 'on' : ''} onClick={() => navigate(p)}>
            <span className="ico">{ico}</span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
