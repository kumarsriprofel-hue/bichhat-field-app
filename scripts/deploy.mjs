// Build the public site WITHOUT the purchased SW26 file and push dist/ to the gh-pages branch.
// Usage: npm run deploy
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SW = 'data/raw/Water_Level_Daily_High-Low_(Tidal)_SW26_2607123636.xlsx';
const tmp = path.resolve('..', 'sw26-hold.xlsx'); // same drive, outside the repo
const run = (c, o = {}) => execSync(c, { stdio: 'inherit', ...o });
const had = fs.existsSync(SW);
if (had) fs.renameSync(SW, tmp);
try {
  run('npm test');
  run('npm run build');
} finally {
  if (had) fs.renameSync(tmp, SW);
  // restore the local sw26.json for local development
  run('npm run data', { stdio: 'ignore' });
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
