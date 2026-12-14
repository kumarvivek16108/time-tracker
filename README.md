# Daybook: plan vs actual time tracker

Plan your day in time blocks, log what really happened (one-tap timer or after the fact), write an evening reflection, and see planned vs actual time by category for the week or month. Protected categories (spiritual practice, sleep, family) are tracked as non-negotiables.

- **React + Vite + TypeScript** web app (a React Native mobile app comes later and will reuse the same Supabase backend)
- **Supabase**: Google sign-in, Postgres with row-level security (each user sees only their own data), realtime sync between laptop and phone; lives in its own `daybook` schema so one Supabase project can serve all your apps
- **Exports**: time log and reflections as CSV (or copied straight into Google Sheets), full JSON backup

## One Supabase project for all your apps

Daybook is built to live in a **shared** Supabase project (for example the one your other apps already use):

- **Users are shared.** `auth.users` is one list of people; the same Google account signs in to every app.
- **Tables are not.** Daybook keeps everything in its own Postgres schema, `daybook`, so it never clashes with other apps' tables (such as `public.profiles`).
- **Nothing runs on sign-up.** A user gets Daybook settings and starter categories the first time they open Daybook (`daybook.ensure_setup()`), so people who only use your other apps are untouched.
- **Row-level security** limits every query to rows where `user_id = auth.uid()`.

Adding another app later: give it its own schema, RLS policies on `user_id = auth.uid()`, optional first-open setup, and add the schema to *Exposed schemas*.

## How time is stored

| What | Stored as | Why |
|---|---|---|
| Block start/end, timer start | `timestamptz`: an exact instant, kept in UTC | Correct everywhere, works across midnight and time-zone changes |
| The user's time zone | `daybook.settings.time_zone`, an IANA name like `Asia/Kolkata` | Decides how times are shown and which "day" a block belongs to |
| Reflection day | `date` in the user's time zone | A reflection belongs to a calendar day, not an instant |
| Template blocks | `'HH:mm'` wall-clock times | "Japa at 05:00" means 05:00 wherever you are |

The time zone is set from the browser on first open and can be changed in **Setup**. If the device's zone differs from the saved one, the app shows a banner offering to switch.

## 1. Set up the database (existing or new Supabase project)

1. Open your Supabase project → **SQL Editor → New query**, paste `supabase/migrations/0001_init.sql`, and run it. It only creates the `daybook` schema; nothing in `public` or `auth` changes. Then run every later file in `supabase/migrations/` in number order (for example `0002_unique_category_names.sql`).
   (With the Supabase CLI instead: `supabase link --project-ref <ref>` then `supabase db push`.)
2. **Project Settings → Data API → Exposed schemas**: add `daybook` and save. (Without this, the app gets "schema must be one of the following" errors.)
3. **Project Settings → API**: copy the **Project URL** and the **anon / publishable** key.

## 2. Sign-in

If your project already has **Google** enabled (Authentication → Sign In / Providers), you only need to allow Daybook's addresses:

- **Authentication → URL Configuration → Redirect URLs**: add `http://localhost:5173` and Daybook's deployed URL (e.g. `https://daybook.vkkr.in`). Leave **Site URL** as it is.

If Google isn't enabled yet:

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials): **Configure consent screen** (External; name it after your brand, since every app on this project shows it), then **Create credentials → OAuth client ID → Web application**.
2. **Authorized redirect URIs**: `https://<your-project-ref>.supabase.co/auth/v1/callback`.
3. Paste the Client ID and secret into Supabase **Authentication → Sign In / Providers → Google** and enable it.
4. Before sharing publicly, set the consent screen to **In production** (in *Testing* only listed test users can sign in).

## 3. Run locally

```bash
cp .env.example .env.local   # then fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run setup                # installs deps using Node 22.23.5 (works from any Node version)
npm run dev                  # http://localhost:5173
```

The project pins Node 22.23.5 as a dev dependency, so `npm run dev/build/preview` always use it. Plain `npm install` is fine on Node 22.12+; on older Node it stops with an `EBADENGINE` error (use `npm run setup` instead).

`npm run build` type-checks and builds to `dist/`.

**Demo mode:** `npm run demo` opens http://localhost:5174 with about 60 days of generated data held in memory: no sign-in, nothing read from or written to Supabase, and it resets on reload. Use it to work on Insights. It only exists in development builds and is never part of the deployed app.

## 4. Deploy on Vercel

1. Push this folder to GitHub (below).
2. On [vercel.com](https://vercel.com): **Add New → Project**, import the repo. Vercel detects Vite.
3. Add the two environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then deploy.
4. Add the Vercel URL to Supabase **Redirect URLs** (step 2).

## 5. Push to GitHub

```bash
cd ~/Documents/utilities/time-tracker
git init -b main
git add .
git commit -m "Daybook: plan vs actual time tracker (React + Supabase)"
gh repo create time-tracker --public --source . --push   # or create the repo on github.com and `git remote add origin … && git push -u origin main`
```

`.env.local` is git-ignored. The anon key is safe in the browser because row-level security limits every query to the signed-in user, but never commit the `service_role` key.

## Using it

- **Today**: two columns, Plan and Actual. Tap an empty spot to add a block, tap a block to edit it, or use **Done as planned** to log a planned block as it happened. Blocks may cross midnight (sleep 22:30–05:30 is one block).
  - Drag a block to move it (same length), or drag its top/bottom edge to change start/end. Times snap to 15-minute steps; a block can't be dropped onto another block in the same column. On a phone, press and hold a block first.
  - The eye button next to **Plan** hides the plan column (remembered on that device).
- **Timer**: tap a category to start; **Stop & log** saves an Actual block. The running timer syncs across devices.
- **Reminders** (while the app is open in a tab): a planned block starting, time not logged for a while, and the evening reflection. Turn on system notifications in **Setup** to get them when the tab is in the background.
- **Evening reflection**: day rating plus what went well, where time leaked, and what to change tomorrow. Saves as you type.
- **Tasks**: a running list of things to do, to look at when planning the day. Type and press Enter (or paste several lines); click a task's circle to move it To do → In progress → Done; double-click to edit; × to delete.
- **Insights**: week or 30 days; plan followed %, hours per day by category, non-negotiables kept, and all reflections.
- **Export** (Setup): pick a date range, then:
  - *Download time log (CSV)*: one row per block per day (blocks crossing midnight are split), with columns `Date, Weekday, Type, Category, Protected, Title, Start, End, Minutes, Hours, Start (UTC), End (UTC), Time zone`
  - *Copy for Google Sheets*: the same rows tab-separated; click A1 in a sheet and paste
  - Reflections as CSV or copy, and a full JSON backup

## Project layout

```
supabase/migrations/0001_init.sql   daybook schema, RLS policies, first-open setup function, realtime
supabase/migrations/0002_unique_category_names.sql   category names unique per user, ignoring case
supabase/migrations/0003_tasks.sql  tasks list
src/lib/time.ts                     time-zone maths (UTC instants ⇄ local days)
src/lib/api.ts                      all Supabase queries
src/lib/csv.ts                      CSV / Google Sheets export
src/state.tsx                       session, settings, categories, realtime refresh
src/reminders.ts                    in-app reminders and notifications
src/views/Today.tsx                 timer, ledger, summary, reflection
src/views/Tasks.tsx                 tasks list
src/views/Insights.tsx              weekly / monthly analysis
src/views/Setup.tsx                 categories, time zone, reminders, exports
```

## Later

- React Native (Expo) app on the same Supabase tables, with local storage + sync and real push notifications
- Offline support for the web app (PWA)
