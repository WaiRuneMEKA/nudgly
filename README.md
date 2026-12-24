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
npx supabase db push --remote --dry-run   # shows the migrations
npx supabase db push --remote
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy --use-api
```

Set the three `VITE_` values in the hosting provider as well, then build again.

To test scheduled notifications, follow the comments in `supabase/snippets/cron-trial.sql`, and run
`cron-trial-cleanup.sql` afterwards. `npm run secrets:copy-dispatch` puts the secret for Vault on the
macOS clipboard.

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
