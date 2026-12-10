import { createClient, SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** True when this build was made with the Supabase project address and public key. */
export const cloudEnabled = !!(url && key);

export const supabase: SupabaseClient | null = cloudEnabled
  ? createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'bichhat-auth' },
    })
  : null;

export const PHOTO_BUCKET = 'field-photos';

/** Address that e-mail links (confirm account, reset password) send people back to. */
export function appUrl() {
  // Inside the Android app the page address is https://localhost/, which e-mail links cannot open: use the website.
  if ((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) {
    return 'https://kumarsriprofel-hue.github.io/bichhat-field-app/';
  }
  return location.origin + import.meta.env.BASE_URL;
}
