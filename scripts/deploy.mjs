// Build the public site WITHOUT the purchased SW26 file and push dist/ to the gh-pages branch.
// Usage: npm run deploy
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

const SW = 'data/raw/Water_Level_Daily_High-Low_(Tidal)_SW26_2607123636.xlsx';
const tmp = path.resolve('..', 'sw26-hold.xlsx'); // same drive, outside the repo
const run = (c, o = {}) => execSync(c, { stdio: 'inherit', ...o });
// One id for this release: the website and the Android app bundle built from the same code share it.
const BUILD_ID = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 13)}-${execSync('git rev-parse --short HEAD').toString().trim()}`;
const SITE = 'https://kumarsriprofel-hue.github.io/bichhat-field-app/';

// The public site must be connected to the database (sign-in + approval). Refuse to publish without it.
const env = fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8') : '';
const val = (k) => (env.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] ?? '').trim();
if (!val('VITE_SUPABASE_URL') || !val('VITE_SUPABASE_ANON_KEY')) {
  console.error('\n.env.local is missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.\nSee docs/DATABASE_SETUP.md. Not deploying an app without sign-in.\n');
  process.exit(1);
}
if (/service_role/.test(Buffer.from((val('VITE_SUPABASE_ANON_KEY').split('.')[1] || ''), 'base64').toString())) {
  console.error('\nVITE_SUPABASE_ANON_KEY is the SECRET service_role key. Use the anon / publishable key.\n');
  process.exit(1);
}
const had = fs.existsSync(SW);
if (had) fs.renameSync(SW, tmp);
try {
  run('npm test');
  run('npm run build', { env: { ...process.env, BUILD_ID } });
  // Same code built for the Android app (served from the app itself, no service worker).
  run('npx vite build --outDir dist-apk --emptyOutDir', { env: { ...process.env, BUILD_ID, BASE_PATH: '/', APK: '1' } });
} finally {
  if (had) fs.renameSync(tmp, SW);
  // restore the local sw26.json for local development
  run('npm run data', { stdio: 'ignore' });
}
// Publish the Android app bundle next to the website; installed APKs download it and update themselves.
{
  const zip = new JSZip();
  const add = (dir, rel = '') => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) add(dir, r);
      else zip.file(r, fs.readFileSync(path.join(dir, r)));
    }
  };
  add('dist-apk');
  fs.mkdirSync('dist/app-update', { recursive: true });
  const name = `bundle-${BUILD_ID}.zip`;
  fs.writeFileSync(path.join('dist/app-update', name), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  fs.writeFileSync('dist/app-update/latest.json', JSON.stringify({ version: BUILD_ID, url: `${SITE}app-update/${name}` }, null, 2));
  fs.rmSync('dist-apk', { recursive: true, force: true });
  console.log(`App update bundle ${BUILD_ID} prepared.`);
}
const remote = execSync('git remote get-url origin').toString().trim();
fs.writeFileSync('dist/.nojekyll', '');
fs.copyFileSync('dist/index.html', 'dist/404.html');
const d = { cwd: 'dist' };
run('git init -q -b gh-pages', d);
run('git add -A', d);
run(`git -c user.name="${execSync('git config user.name').toString().trim()}" -c user.email="${execSync('git config user.email').toString().trim()}" commit -q -m "Deploy ${new Date().toISOString()}"`, d);
run(`git push -f "${remote}" gh-pages`, d);
fs.rmSync('dist/.git', { recursive: true, force: true });
console.log('Deployed to gh-pages.');
