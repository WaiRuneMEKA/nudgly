# Nudgly

Personal calendar and tasks web app, installed as a PWA on iPhone and used in a browser on Mac.
This repository is public: no personal data, real names, private paths or screenshots in any file.

## Commands

Use the Node.js version in `.nvmrc` (`nvm use`).

| Command | What it does |
|---|---|
| `npm run dev` | Dev server (no service worker) |
| `npm run build` | Typecheck and production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run check` | Typecheck, lint and unit tests |
| `.claude/check.sh` | Same, and selects the right Node.js version first |
| `npm run test:e2e` | Build, then Playwright in Chromium and WebKit |
| `npm run icons` | Render the PNG icons from `public/icon.svg` and `assets/icon-maskable.svg` |

First e2e run on a machine: `npx playwright install chromium webkit`.

## Structure

- `shared/`: pure logic, no React and no DOM
- `src/app/`: routes and layout choice (`useLayout.ts` holds the only phone/Mac media query)
- `src/features/`: one folder per feature
- `src/components/`: UI used by several features
- `src/lib/`: browser helpers, including `appUpdater.ts` (service worker registration and updates)
- `src/styles/tokens.css`: design tokens for light and dark, exposed to Tailwind in `index.css`
- `src/sw.ts`: service worker
- `tests/e2e/`: Playwright; unit tests sit next to the code they test

## Rules

- TypeScript is strict. No `any`.
- No secrets in code, logs or tests. Never give a secret a `VITE_` prefix: those values are public.
  Do not read `.env*` files other than `.env.example`.
- All-day dates are plain `YYYY-MM-DD` values. Never turn them into a UTC midnight timestamp.
- Pure logic goes in `shared/`, with unit tests.
- The week starts on Monday.
- The service worker caches app files only. Never cache API responses.
- Never reload the page for an update unless the user pressed Update in that tab.
- Colors come from the tokens. The look is a classic flat calendar: no cards, gradients, glass or
  heavy shadows. UI text is in English.
- Fix the cause of a failing test. Do not disable, skip or weaken tests to get a pass.
