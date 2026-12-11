// Self-update for the Android app (APK).
// The APK runs its own built-in copy of the app (so it works offline from the first launch and keeps
// its records). Each time the website is published, a matching app bundle is published next to it
// (app-update/latest.json + a .zip). When online, the APK downloads a newer bundle in the background;
// it is used from the next app start, or at once if the person taps "Reload".
// If a new bundle ever fails to start, the updater rolls back to the previous one automatically.

const SITE = 'https://kumarsriprofel-hue.github.io/bichhat-field-app/';

export const isNativeApp = () => !!(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();

let checking = false;
let readyApply: null | (() => Promise<void>) = null;

/** Subscribe to "a newer version is downloaded"; called at once if it already is. Returns an unsubscribe. */
export function onUpdateReady(cb: (apply: () => Promise<void>) => void) {
  if (readyApply) cb(readyApply);
  const h = () => readyApply && cb(readyApply);
  window.addEventListener('bichhat:update-ready', h);
  return () => window.removeEventListener('bichhat:update-ready', h);
}

/** Call once at start-up (before sign-in). */
export async function startAppUpdates() {
  const onReady = (apply: () => Promise<void>) => {
    readyApply = apply;
    window.dispatchEvent(new Event('bichhat:update-ready'));
  };
  if (!isNativeApp()) return;
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
  // Tell the updater this version started correctly (otherwise it would roll back).
  await CapacitorUpdater.notifyAppReady().catch(() => {});

  const check = async () => {
    if (checking || !navigator.onLine) return;
    checking = true;
    try {
      const res = await fetch(`${SITE}app-update/latest.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const latest = (await res.json()) as { version: string; url: string };
      if (!latest.version || latest.version === __BUILD_ID__) return;
      const { bundles } = await CapacitorUpdater.list();
      const bundle = bundles.find((b) => b.version === latest.version && b.status !== 'error') ?? (await CapacitorUpdater.download({ url: latest.url, version: latest.version }));
      await CapacitorUpdater.next({ id: bundle.id }); // used automatically from the next start
      onReady(async () => {
        await CapacitorUpdater.set({ id: bundle.id }); // switch now (reloads the app)
      });
    } catch {
      /* no network or a bad download: try again later */
    } finally {
      checking = false;
    }
  };
  void check();
  window.addEventListener('online', () => void check());
  window.setInterval(() => void check(), 30 * 60 * 1000);
}
