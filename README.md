# Bichhat Field Survey (offline PWA)

Offline-first field data collection for the embankment-failure survey in Assasuni and Shyamnagar, Satkhira
(Bichhat breach, 31 March 2025, Kholpetua River, polder 7/2). React + Vite + TypeScript, Dexie (IndexedDB),
Leaflet, installable on Android, works with no network once installed.

- Field guide (EN + BN): [docs/USER_GUIDE.md](docs/USER_GUIDE.md)
- Night-before checklist: [docs/NIGHT_BEFORE_CHECKLIST.md](docs/NIGHT_BEFORE_CHECKLIST.md)
- Online database + sign-in set-up (Supabase): [docs/DATABASE_SETUP.md](docs/DATABASE_SETUP.md)
- Placeholders you still need to fill: see “Open items” below.

## Project layout

| Path | What it is |
|---|---|
| `data/raw/` | Source files: breach inventory, reaches (UTM 45N GeoJSON + KML), SW26 gauge |
| `scripts/build-reference.mjs` | Converts `data/raw` → `public/data/*.geojson / sw26.json` (WGS 84). Runs before every `dev`/`build` |
| `src/forms.ts` | All 11 forms: fields, units, ranges, options (EN/BN), data-dictionary text, computed fields |
| `src/lib/` | Calculations: levelling, datum, crest geometry, freeboard, bigha, polygon area, duplicates, UTM |
| `src/export/` | Backup/merge and the publication export (xlsx, csv, geojson, kml, photos, checksums, methods) |
| `src/cloud/` | Sign-in and approval gate, upload of records and photos to Supabase, admin download |
| `supabase/schema.sql` | Database tables and security rules (run once in the Supabase SQL editor) |
| `tests/` | Unit tests (`npm test`) |

## Run on a computer

1. Install Node.js 22 or newer.
2. In this folder:
   ```powershell
   npm install
   ```
3. Development server:
   ```powershell
   npm run dev
   ```
4. Tests:
   ```powershell
   npm test
   ```
5. Production build (output in `dist/`):
   ```powershell
   npm run build
   ```

## Deploy to GitHub Pages (step by step)

**Current set-up:** the site is published from the `gh-pages` branch, built on this PC with
`npm run deploy` (builds without the SW26 file and pushes `dist/` to `gh-pages`). It needs
`.env.local` with the Supabase address and public key (see [docs/DATABASE_SETUP.md](docs/DATABASE_SETUP.md));
without it the deploy stops, so the public site is never published without sign-in.
Local builds without `.env.local` run in local-only mode (no sign-in, no upload).

**Optional automatic deploys:** run `gh auth refresh -h github.com -s workflow` once, copy
`docs/github-actions-deploy.yml` to `.github/workflows/deploy.yml`, push, and set
Settings → Pages → Source to *GitHub Actions*. Then every push to `main` redeploys.

The steps below describe a fresh set-up with GitHub Actions.

The site is served from `https://<github-user>.github.io/bichhat-field-app/`. If you name the repository
differently, the workflow sets the path automatically from the repository name.

1. Create an **empty** repository on GitHub named `bichhat-field-app` (no README, no licence).
   Public repositories get Pages for free; for a private repository you need a paid GitHub plan.
2. In this folder, connect and push (replace `<github-user>`):
   ```powershell
   git init -b main
   ```
   ```powershell
   git add .
   ```
   ```powershell
   git commit -m "Bichhat field app"
   ```
   ```powershell
   git remote add origin https://github.com/<github-user>/bichhat-field-app.git
   ```
   ```powershell
   git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Open the **Actions** tab. The “Deploy to GitHub Pages” workflow runs the tests, builds and publishes.
   When it is green, the app is live at `https://<github-user>.github.io/bichhat-field-app/`.
5. Every later `git push` to `main` redeploys. Phones show “A new version is ready → Update now”
   the next time they open the app online. Data on the phones is not affected by updates.

> **SW26 gauge data are not in the repository** (purchased BWDB data, invoice 2607123636). The file
> `data/raw/Water_Level_Daily_High-Low_(Tidal)_SW26_2607123636.xlsx` is git-ignored: local builds use it,
> the public site is built without it, and the app then hides the SW26 map marker and the
> “SW26 daily max (same date)” value in the water-level form. Everything else works the same.
>
> The breach inventory and reach files in `data/raw/` and `public/data/` become public with the site.
> If they must stay private until the paper is published, use a private repository with a paid plan,
> or remove them and load them another way.

## Install on an Android phone

1. Open **Chrome** on the phone (with internet) and go to the site address.
2. Wait for the message “Ready to work offline”.
3. Chrome menu **⋮ → Add to Home screen → Install**. The app gets its own icon and opens full-screen.
4. Open the app from the icon. Allow **Location** when asked, and **Camera** / **Microphone** when you
   first take a photo or record audio.
5. **Settings**: Device ID (P1, P2, … different on every phone), team list, your name, consent text.
6. **Settings → Offline base map → Download tiles** while on Wi-Fi.
7. Test: turn on airplane mode, open the app from the icon, create a demo record, look at the map.

Data are stored in the phone’s browser storage for this site. **Do not** use “Clear browsing data /
site data” for Chrome on the field phones, and do not uninstall the app before a backup has been copied.

## How the data are handled

- Record ID: `<FORM>-<DEVICE>-<YYYYMMDD>-<NNN>`, date in Asia/Dhaka.
- Every form is autosaved while being filled in. Saved records keep a full edit history (old value,
  new value, time, surveyor). Nothing is deleted; records are voided with a reason.
- GPS: WGS 84 with 7 decimals, accuracy, altitude (flagged unreliable), fix time, UTM 45N; threshold 10 m
  (Settings) with typed override; optional 30 s averaging. Nearest reach / inventory record and distance
  from the Bichhat breach are computed automatically.
- Datum: MSL = PWD − 0.46 m. Both values stored.
- Backups: one .zip (JSON + photos + audio). Import on the laptop merges by `record_id`; conflicts
  (both sides edited) keep the most recent version, combine both histories and are listed on screen.
- Publication export: only saved, non-void, non-demo records. Interview free text, interview notes,
  interview photos and audio are withheld unless “include free text” is ticked; interview locations
  are rounded to ~100 m unless “exact interview locations” is ticked. Names/phones are never exported.

### Export contents

`Field_Data_Supplementary.xlsx` (README, Data_Dictionary, S5_Sessions, S6_Benchmarks, S7_CrestSurvey,
S7a_CrestPoints, S8_Breach, S9_FloodDepth, S10_Interviews, S11_Bunds, S12_Soil, S13_InventoryVerification,
S14_WaterLevel, S15_FloodBoundary, Edit_Log), the same tables in `csv/`, `field_points.geojson`,
`flood_boundary.geojson`, `crest_profiles.geojson`, `field_data.kml`, `photos/<record_id>_<n>.jpg`,
`photo_manifest.csv`, `crest_summary.csv`, `checksums.txt` (SHA-256), `export_log.txt`, `METHODS_FIELD.md`.

## Open items (placeholders — not invented)

1. **Consent statement** (Bangla + English): paste the ethics-approved text in Settings. Interviews are blocked until the Bangla text is entered.
2. **Ethics approval** reference in `METHODS_FIELD.md` is left as `[…]` for you to fill.
3. **Team list, device IDs, equipment models, benchmark IDs/elevations**: entered in the app; nothing is pre-filled.
4. **Chainage** is entered by hand (the reaches file holds segment centre points, not a centreline).
   If you get an embankment centreline, chainage can be computed automatically.
5. The inventory file has **45 records (B01–B45), 34 with coordinates** — the brief said 44. The app uses all 45.
