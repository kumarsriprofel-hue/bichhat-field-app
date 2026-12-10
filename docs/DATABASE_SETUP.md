# Online database and sign-in: set-up (Supabase)

The app now needs a sign-in. Anyone can register, but **nobody can collect or upload data until you
approve them**. Approved surveyors' saved records and photos upload to your Supabase database
automatically whenever their phone is online. The phone still works fully offline in the field.

You do steps 1–6 once (about 15 minutes). You need a Supabase account (free).

## 1. Create the Supabase project

1. Go to <https://supabase.com>, sign up and click **New project**.
2. Name: `bichhat-field`. Region: **Southeast Asia (Singapore)** or **South Asia (Mumbai)** (closest to Bangladesh).
3. Set a database password and keep it somewhere safe (you will not need it for the app).
4. Wait until the project is ready.

## 2. Create the tables and security rules

1. In the project: **SQL Editor → New query**.
2. Open `supabase/schema.sql` from this folder, copy everything, paste, click **Run**.
   It should end with “Success. No rows returned”. Running it again later is safe.

## 3. Sign-in settings

1. **Authentication → URL Configuration**
   - **Site URL**: `https://kumarsriprofel-hue.github.io/bichhat-field-app/`
   - **Redirect URLs** → Add: `https://kumarsriprofel-hue.github.io/bichhat-field-app/`
     (and `http://localhost:5173/bichhat-field-app/` if you test on your computer).
2. **Authentication → Sign In / Providers → Email**: keep **Email** enabled and
   **Confirm email** on. Minimum password length 8.

> Supabase's built-in email sender only sends a few emails per hour. That is enough for a small
> team registering one by one. For many people at once, set up your own SMTP under
> Authentication → Emails → SMTP Settings.

## 4. Connect the app

1. **Project Settings → API** (or the **Connect** button): copy the **Project URL** and the
   **anon / publishable** key. **Never** use the `service_role` / secret key in the app.
2. In the app folder, copy `.env.example` to `.env.local` and fill in both values:
   ```
   VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   ```
   `.env.local` is not uploaded to GitHub. The anon key is designed to be public (it ends up inside
   the app); the database rules from step 2 are what protect the data.
3. Publish the app:
   ```powershell
   npm run deploy
   ```
   The deploy script refuses to publish if `.env.local` is missing or holds the secret key.

## 5. Make yourself the admin

1. Open the app, **Register** with your own email, open the confirmation email, and sign in.
   You will see “Waiting for approval”.
2. In Supabase **SQL Editor**, run (with your email):
   ```sql
   update public.profiles set role = 'admin', status = 'approved' where email = 'YOUR_EMAIL_HERE';
   ```
3. In the app tap **Check again**. You now see **Settings → Online database → Manage surveyors**.

## 6. Approve surveyors

1. Each surveyor installs the app, taps **Register** (name, email, password) and confirms the email.
2. You open **Settings → Online database → Manage surveyors**, give each person a **device ID**
   (P1, P2, … one per phone) and tap **Approve**. Their phone picks up the device ID and their name.
3. **Block** removes access: their app locks the next time it is online (it re-checks every
   5 minutes and when the app is opened). Their uploaded records stay in the database.

## What is protected, and how

| Rule | Enforced by |
|---|---|
| Pending or blocked accounts cannot read or upload anything | Database row-level security |
| A surveyor can read and change only their own records and photos | Database row-level security |
| Nobody can delete records or change who owns them | Database (no delete rule, owner trigger) |
| Only an admin can approve, block or assign device IDs | Database row-level security |
| Visitors who are not signed in get nothing | Database grants |
| The app screens stay locked until the account is approved | The app |

These rules were tested against the real `schema.sql` in an embedded Postgres (22 checks). They have
not yet been tried on your live Supabase project: after set-up, register a second test account and
check that it stays at “Waiting for approval” and that it cannot see your records once approved.

## Field use and offline

- A surveyor must be online **once** to sign in. After that the app opens offline using the last
  approval seen on that phone; it shows “Offline — using your last approved sign-in”.
- Saved records and photos queue on the phone and upload when online (header shows ☁ and the number
  waiting). **Settings → Online database → Upload now** forces it.
- **Not uploaded:** demo records, drafts, interview **audio**, the private contact list.
  Interview records themselves (answers, free text) are uploaded to your private database.
- Keep making the daily backup .zip as well; it is the copy that does not depend on the internet.

## Getting the data out

- **In the app (admin):** Settings → Online database → **Download all records from the database**
  merges every surveyor's records and photos into your device; then use **Export for publication**.
- **In Supabase:** Table Editor → `records` → Export to CSV. The full record (all form fields,
  GPS, edit history) is in the `rec` column as JSON; `form`, `device_id`, `lat`, `lon`,
  `local_date`, `quality_flag` and `void` are separate columns for filtering. Photos are in
  Storage → `field-photos/<user id>/<record id>/`.

## Things to know about the free plan

- 500 MB database and 1 GB file storage. Phone photos are about 1–3 MB each, so around 300–800
  photos fit; upgrade or download and clear old photos if you need more.
- **A free project is paused after a week without activity.** Before going to the field, open the
  Supabase dashboard and make sure the project is active (click **Restore** if it is paused).
  While paused, phones keep working offline and upload once it is restored.
