# TRADE IQ — Setup guide (Supabase + Vercel)

No coding needed. About 20 minutes. You need a GitHub account, a Supabase account and a Vercel account (all free tiers work).

## 1. Create the Supabase project

1. Go to supabase.com → **New project**. Pick a name (e.g. `trade-iq`), a strong database password, and the region closest to you (Mumbai: `ap-south-1`).
2. Wait for the project to finish setting up.

## 2. Create the database tables

1. In Supabase open **SQL Editor → New query**.
2. Open `supabase/migrations/20261209000000_phase1_core.sql` from this project, copy everything, paste it, click **Run**.
3. You should see "Success. No rows returned". This creates the tables, security rules and the private `screenshots` storage bucket.

## 3. Configure login

1. **Authentication → Providers → Email**: keep Email enabled.
2. **Authentication → URL Configuration**: after step 5, set **Site URL** to your Vercel address (e.g. `https://trade-iq-yourname.vercel.app`).
3. Optional: turn off "Confirm email" if you want to sign in immediately without the confirmation email.

## 4. Put the code on GitHub

Create an empty private repository (e.g. `trade-iq`) and upload this project's files (everything except `node_modules` and `dist`).

## 5. Deploy on Vercel

1. vercel.com → **Add New → Project** → import the `trade-iq` repository.
2. Framework preset: **Vite** (detected automatically). Build command `npm run build`, output `dist`.
3. **Environment Variables** — add from Supabase (**Connect** button, or **Project Settings → API Keys**):
   - `VITE_SUPABASE_URL` = Project URL (`https://<project-ref>.supabase.co`)
   - `VITE_SUPABASE_ANON_KEY` = the **Publishable key** (`sb_publishable_…`). It replaces the legacy anon key; a legacy anon key also works.
4. Click **Deploy**. Open the URL, create your login, add your first account.

The publishable key is designed to be public; Row Level Security keeps every user's data private. Never put the secret key (`sb_secret_…` or legacy `service_role`) in any variable that starts with `VITE_`.

Supabase Free allows 2 active projects and pauses a project after 7 days without activity (resume it from the dashboard).

## 6. First steps in the app

1. **Accounts** → add your USD and/or INR account with starting balance.
2. **Settings → General** → check timezone (Asia/Kolkata), the USD→INR rate and session hours.
3. **Settings → Instruments** → check contract sizes against your broker (MT5: right-click symbol → Specification). US30 especially differs between brokers.
4. **Journal → Import** → upload your MT5 history (History tab → right-click → Report → Open XML). Set the broker server-time offset.
5. Use **Demo mode** (sidebar toggle) any time to explore with sample data — it never touches your real data.

## Backups

Settings → Data & backup → **Full backup (JSON)**. Keep a copy weekly. Restore validates the file before replacing anything.

## Phase 3 (later)

The AI coach will need `ANTHROPIC_API_KEY` added in Vercel (without the `VITE_` prefix, so it stays on the server).

## For developers

```bash
npm install
cp .env.example .env.local   # optional: add Supabase keys; without them the app runs in local/demo mode
npm run dev                  # http://localhost:5173
npm test                     # statistics engine unit tests
npm run build
```

Database tests (needs a local PostgreSQL 15+):

```bash
createdb tiq && psql -d tiq -f supabase/tests/supabase_stub.sql \
  && psql -d tiq -f supabase/migrations/20261209000000_phase1_core.sql \
  && psql -d tiq -f supabase/tests/rls_test.sql
```
