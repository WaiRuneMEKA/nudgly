# Nudgly

A personal calendar web app for homework, projects, meetings, exams and events, with push reminders on iPhone.

- Installs on iPhone from Safari with Add to Home Screen, and runs in the browser on Mac
- Calendar views plus a Tasks page that shows what is done and what is not
- Single user, with public sign-up turned off

**Status:** early development. The calendar on iPhone shows, adds, edits, completes and searches items, and manages
calendars. Push notifications are being tried out. The Mac calendar, the Tasks page and editing of repeating items come
next.

**Planned stack:** TypeScript, React, Vite, Tailwind CSS, Supabase, Vercel

## Setup

Requires Node.js 26 (see `.nvmrc`), and [Deno](https://deno.com) 2 to check the Edge Functions.

```sh
nvm use
npm install
cp .env.example .env.local   # then fill in the VITE_ values
npm run dev
```

Without the `VITE_` values the app only shows which ones are missing.

### Supabase

1. Create a project, turn off sign-ups, and add your own user in the dashboard. The project must sign
   user tokens with an asymmetric JWT signing key, which is the default for new projects.
2. `npm run secrets:generate` creates `supabase/functions/.env` and prints the VAPID public key for
   `VITE_VAPID_PUBLIC_KEY`. Keep these keys: with new ones every device has to turn on notifications
   again.
3. Connect the project and set it up:

```sh
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy --use-api
```

4. Let the database call the functions. Under Integrations > Vault in the dashboard, add two secrets with exactly
   these names:
   - `project_url`: `https://<project-ref>.supabase.co`
   - `dispatch_secret`: the value of `DISPATCH_SECRET`. `npm run secrets:copy-dispatch` puts it on the macOS clipboard.
5. Create the tables, and the cron job that sends the alerts. It calls `dispatch` from the first minute on, so the
   functions and Vault come first:

```sh
npx supabase db push --remote --dry-run   # shows the migrations
npx supabase db push --remote
```

Set the three `VITE_` values in the hosting provider as well, then build again.

When no alerts arrive, look at what cron did (without the secrets in Vault it fails with a message), and at what the
function answered. 401 means that the two copies of the secret differ.

```sql
select start_time, status, return_message from cron.job_run_details order by start_time desc limit 5;
select created, status_code, timed_out, content from net._http_response order by created desc limit 5;
select status, last_error, count(*) from public.notification_jobs group by 1, 2;
```

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Typecheck and production build |
| `npm run preview` | Serve the production build |
| `npm run check` | Typecheck, lint and unit tests, including the Edge Functions |
| `npm run test:e2e` | Browser tests (first run `npx playwright install chromium webkit`) |
| `npm run db:start` / `db:stop` | Local Supabase, needs Docker or a compatible runtime |
| `npm run test:db` | Database and data layer tests against the local Supabase |
| `npm run db:types` | Generate the database types from the local Supabase |
| `npm run icons` | Render the PNG icons from their SVG sources |
