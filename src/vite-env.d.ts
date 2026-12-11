/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />
declare const __APP_VERSION__: string;
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

// <pk-dev-footer>: shared "Developer info + Created apps" band (public/pk-dev-footer.js)
declare namespace JSX {
  interface IntrinsicElements {
    'pk-dev-footer': { current?: string; 'logo-color'?: string; class?: string };
  }
}

declare const __BUILD_ID__: string;
