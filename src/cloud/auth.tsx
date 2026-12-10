// Sign-in gate. When the app is built with a Supabase project, nobody can use it until they have
// signed in AND the project lead (admin) has approved their account. The database enforces the same
// rule, so a modified copy of the app cannot upload data either.
//
// Field work happens without network: once a surveyor has been approved on this phone, the app
// remembers that approval and keeps working offline. It is checked again whenever the phone is online.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useT } from '../i18n';
import { useSettings } from '../hooks';
import { appUrl, cloudEnabled, supabase } from './client';
import { Logo } from '../components/Logo';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: 'surveyor' | 'admin';
  status: 'pending' | 'approved' | 'blocked';
  device_id: string | null;
  note: string;
  created_at: string;
  approved_at?: string | null;
}

export type Gate =
  | { kind: 'loading' }
  | { kind: 'login' }
  | { kind: 'need_online' }
  | { kind: 'pending'; profile: Profile | null }
  | { kind: 'blocked'; profile: Profile }
  | { kind: 'ready'; profile: Profile; offline: boolean };

/** Decide what to show. Pure function (unit-tested). */
export function decideGate(i: { uid: string | null; fetched: Profile | 'missing' | 'error' | null; cached: Profile | null; online: boolean }): Gate {
  const byStatus = (p: Profile, offline: boolean): Gate =>
    p.status === 'approved' ? { kind: 'ready', profile: p, offline } : p.status === 'blocked' ? { kind: 'blocked', profile: p } : { kind: 'pending', profile: p };
  if (i.uid) {
    if (i.fetched && typeof i.fetched === 'object') return byStatus(i.fetched, false);
    if (i.fetched === 'missing') return { kind: 'pending', profile: null };
    // Could not reach the database: fall back to the last approval seen on this phone for this user.
    if (i.cached && i.cached.id === i.uid) return byStatus(i.cached, true);
    return { kind: 'need_online' };
  }
  // No stored session. Offline with a remembered approval: keep the field app usable.
  if (!i.online && i.cached?.status === 'approved') return { kind: 'ready', profile: i.cached, offline: true };
  return { kind: 'login' };
}

const CACHE_KEY = 'bichhat-profile';
const readCache = (): Profile | null => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch {
    return null;
  }
};
const writeCache = (p: Profile | null) => (p ? localStorage.setItem(CACHE_KEY, JSON.stringify(p)) : localStorage.removeItem(CACHE_KEY));

interface AuthValue {
  profile: Profile | null;
  offline: boolean;
  signOut: () => Promise<void>;
  recheck: () => Promise<void>;
}
export const AuthCtx = createContext<AuthValue>({ profile: null, offline: false, signOut: async () => {}, recheck: async () => {} });
export const useAuth = () => useContext(AuthCtx);

const timeout = <T,>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

/** User id of the session saved on this phone, read directly (no network). */
function storedUid(): string | null {
  try {
    return JSON.parse(localStorage.getItem('bichhat-auth') || 'null')?.user?.id ?? null;
  } catch {
    return null;
  }
}

async function fetchProfile(uid: string): Promise<Profile | 'missing' | 'error'> {
  if (!navigator.onLine) return 'error';
  try {
    // Short timeout: with a weak field connection the app must fall back to the remembered approval quickly.
    const { data, error } = await supabase!.from('profiles').select('*').eq('id', uid).abortSignal(AbortSignal.timeout(6000)).maybeSingle();
    if (error) return 'error';
    return (data as Profile) ?? 'missing';
  } catch {
    return 'error';
  }
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [gate, setGate] = useState<Gate>({ kind: 'loading' });
  const [recovery, setRecovery] = useState(false);
  const [linkError, setLinkError] = useState('');
  // Why the last sign-in was refused (request not yet approved, or access removed).
  const [refused, setRefused] = useState<'' | 'not_approved' | 'blocked_text'>('');

  const evaluate = useCallback(async () => {
    if (!supabase) return;
    let uid: string | null = null;
    try {
      // getSession can wait a long time while it retries a token refresh without network.
      const res = !navigator.onLine ? storedUid() : await timeout(supabase.auth.getSession().then((r) => r.data.session?.user.id ?? null), 4000, 'timeout' as const);
      uid = res === 'timeout' ? storedUid() : res;
    } catch {
      uid = storedUid();
    }
    const fetched = uid ? await fetchProfile(uid) : null;
    if (fetched && typeof fetched === 'object') writeCache(fetched);
    if (fetched === 'missing') writeCache(null);
    const g = decideGate({ uid, fetched, cached: readCache(), online: navigator.onLine });
    if (g.kind === 'pending' || g.kind === 'blocked') {
      // Only approved people may sign in: end the session and say why on the sign-in page.
      setRefused(g.kind === 'blocked' ? 'blocked_text' : 'not_approved');
      writeCache(null);
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        /* the session is dropped locally either way */
      }
      setGate({ kind: 'login' });
      return;
    }
    setGate(g);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    // Links in e-mails come back as #access_token=… or #error=…: read the error, then clean the address.
    const h = location.hash;
    if (/error_description=/.test(h)) setLinkError(decodeURIComponent(h.match(/error_description=([^&]*)/)![1].replace(/\+/g, ' ')));
    if (/type=(recovery|invite)/.test(h)) setRecovery(true); // reset link or admin invitation: choose a password
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (/access_token|error_description/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#/');
      void evaluate();
    });
    void evaluate();
    // Re-check the account when the phone comes online, when the app is brought back, and every 5 minutes,
    // so a block by the project lead takes effect quickly.
    const on = () => void evaluate();
    const onVis = () => document.visibilityState === 'visible' && on();
    window.addEventListener('online', on);
    document.addEventListener('visibilitychange', onVis);
    const timer = window.setInterval(on, 5 * 60 * 1000);
    return () => {
      sub.subscription.unsubscribe();
      window.removeEventListener('online', on);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(timer);
    };
  }, [evaluate]);

  const signOut = useCallback(async () => {
    writeCache(null);
    try {
      await supabase?.auth.signOut({ scope: 'local' });
    } finally {
      setGate({ kind: 'login' });
    }
  }, []);

  if (!cloudEnabled) return <AuthCtx.Provider value={{ profile: null, offline: false, signOut: async () => {}, recheck: async () => {} }}>{children}</AuthCtx.Provider>;
  if (recovery) return <AuthShell><SetNewPassword onDone={() => (setRecovery(false), void evaluate())} /></AuthShell>;
  switch (gate.kind) {
    case 'loading':
      return <AuthShell><div className="muted">…</div></AuthShell>;
    case 'login':
      return <AuthShell><Login linkError={linkError} refused={refused} clearRefused={() => setRefused('')} /></AuthShell>;
    case 'need_online':
      return <AuthShell><Notice title="🌐" text="need_online" onAgain={evaluate} onSignOut={signOut} /></AuthShell>;
    case 'pending':
      return <AuthShell><Notice title="pending_title" text="pending_text" email={gate.profile?.email} onAgain={evaluate} onSignOut={signOut} /></AuthShell>;
    case 'blocked':
      return <AuthShell><Notice title="blocked_title" text="blocked_text" email={gate.profile.email} onAgain={evaluate} onSignOut={signOut} /></AuthShell>;
    case 'ready':
      return <AuthCtx.Provider value={{ profile: gate.profile, offline: gate.offline, signOut, recheck: evaluate }}>{children}</AuthCtx.Provider>;
  }
}

function AuthShell({ children }: { children: React.ReactNode }) {
  const { t } = useT();
  const { s, update } = useSettings();
  return (
    <div className="app auth">
      <header className="topbar">
        <span className="brand">{t('app')}</span>
        <span className="chips">
          <button className={`chip ${s.lang === 'en' ? 'on' : ''}`} onClick={() => update({ lang: 'en' })}>EN</button>
          <button className={`chip ${s.lang === 'bn' ? 'on' : ''}`} onClick={() => update({ lang: 'bn' })}>বাংলা</button>
        </span>
      </header>
      <main className="auth-main">
        <div className="auth-logo">
          <Logo animated size={136} />
        </div>
        {children}
      </main>
      <pk-dev-footer current="bichhat" class="auth-dev" />
    </div>
  );
}

type Mode = 'signin' | 'register' | 'forgot';

function Login({ linkError, refused, clearRefused }: { linkError: string; refused: '' | 'not_approved' | 'blocked_text'; clearRefused: () => void }) {
  const { t } = useT();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(linkError);
  const [ok, setOk] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setErr('');
    setOk('');
    clearRefused();
    if (!navigator.onLine) return setErr(t('need_online'));
    // Check here (not with the browser's own pop-ups, which some phones hide) so the reason is always visible.
    if (mode === 'register' && !name.trim()) return setErr(`${t('full_name')}?`);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr(`${t('email')}?`);
    if (mode === 'register' && password.length < 8) return setErr(t('new_password'));
    if (mode === 'signin' && !password) return setErr(`${t('password')}?`);
    setBusy(true);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) setErr(error.message);
      } else if (mode === 'register') {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { full_name: name.trim() }, emailRedirectTo: appUrl() } });
        if (error) setErr(error.message);
        else if (data.user && data.user.identities?.length === 0) setErr('This email is already registered. Sign in instead.');
        else if (!data.session) (setOk(t('register_done')), setMode('signin'), setPassword(''));
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: appUrl() });
        if (error) setErr(error.message);
        else setOk(t('reset_sent'));
      }
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const switchTo = (m: Mode) => (setMode(m), setErr(''), setOk(''), clearRefused());
  return (
    <>
      <div className="card welcome-card">
        <h2>{t('welcome_title')}</h2>
        <p>{t('welcome_text')}</p>
      </div>
      <div className="auth-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode !== 'register'} className={mode !== 'register' ? 'on' : ''} onClick={() => switchTo('signin')}>{t('sign_in')}</button>
        <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'on' : ''} onClick={() => switchTo('register')}>{t('register')}</button>
      </div>
    <form className="card auth-card" onSubmit={submit} noValidate>
      {mode === 'register' && <p className="hint">{t('register_hint')}</p>}
      {mode === 'forgot' && <p className="hint">{t('forgot_hint')}</p>}
      {mode === 'register' && (
        <label className="field">
          <span className="lbl">{t('full_name')}</span>
          <input required value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <label className="field">
        <span className="lbl">{t('email')}</span>
        <input required type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {mode !== 'forgot' && (
        <label className="field">
          <span className="lbl">{mode === 'register' ? t('new_password') : t('password')}</span>
          <input required type="password" minLength={mode === 'register' ? 8 : undefined} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
      )}
      {refused && <div className="warn">{t(refused)}</div>}
      {err && <div className="warn">{err}</div>}
      {ok && <div className="okmsg">{ok}</div>}
      <button className="btn primary big grow" disabled={busy}>
        {busy ? '…' : mode === 'signin' ? t('sign_in_btn') : mode === 'register' ? t('send_request') : t('send_reset')}
      </button>
      <div className="row">
        {mode === 'signin' ? (
          <button type="button" className="linklike" onClick={() => (setMode('forgot'), setErr(''))}>{t('forgot_password')}</button>
        ) : mode === 'forgot' ? (
          <button type="button" className="linklike" onClick={() => setMode('signin')}>{t('back_to_sign_in')}</button>
        ) : null}
      </div>
    </form>
    </>
  );
}

function SetNewPassword({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="card auth-card"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (pw.length < 8) return setErr(t('new_password'));
        setBusy(true);
        const { error } = await supabase!.auth.updateUser({ password: pw });
        setBusy(false);
        if (error) setErr(error.message);
        else onDone();
      }}
    >
      <label className="field">
        <span className="lbl">{t('new_password')}</span>
        <input required type="password" minLength={8} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </label>
      {err && <div className="warn">{err}</div>}
      <button className="btn primary big grow" disabled={busy}>{t('set_password')}</button>
    </form>
  );
}

function Notice({ title, text, email, onAgain, onSignOut }: { title: string; text: 'need_online' | 'pending_text' | 'blocked_text'; email?: string; onAgain: () => void; onSignOut: () => void }) {
  const { t } = useT();
  return (
    <div className="card auth-card">
      <div className="card-title">{title === '🌐' ? '🌐' : t(title as 'pending_title' | 'blocked_title')}</div>
      <p>{t(text)}</p>
      {email && <p className="mono small">{email}</p>}
      <div className="row">
        <button className="btn primary" onClick={onAgain}>{t('check_again')}</button>
        <button className="btn ghost" onClick={onSignOut}>{t('sign_out')}</button>
      </div>
    </div>
  );
}
