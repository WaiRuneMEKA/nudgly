# Nudgly

A personal calendar web app for homework, projects, meetings, exams and events, with push reminders on iPhone.

- Installs on iPhone from Safari with Add to Home Screen, and runs in the browser on Mac
- Calendar views plus a Tasks page that shows what is done and what is not
- Single user, with public sign-up turned off

**Status:** early development. The app shell runs and installs, but there are no calendar features yet.

**Planned stack:** TypeScript, React, Vite, Tailwind CSS, Supabase, Vercel

## Setup

Requires Node.js 26 (see `.nvmrc`).

```sh
nvm use
npm install
npm run dev
```

No environment variables are needed yet. `.env.example` lists the names used later.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Typecheck and production build |
| `npm run preview` | Serve the production build |
| `npm run check` | Typecheck, lint and unit tests |
| `npm run test:e2e` | Browser tests (first run `npx playwright install chromium webkit`) |
| `npm run icons` | Render the PNG icons from their SVG sources |
