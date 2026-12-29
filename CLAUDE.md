# Nudgly

Personal calendar and tasks web app, installed as a PWA on iPhone and used in a browser on Mac.
This repository is public: no personal data, real names, private paths or screenshots in any file.

## Commands

Use the Node.js version in `.nvmrc` (`nvm use`). The Edge Function checks need Deno 2.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server (no service worker) |
| `npm run build` | Typecheck and production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run check` | Typecheck, lint, unit tests and `test:functions` |
| `.claude/check.sh` | Same, and selects the right Node.js version first |
| `npm run test:e2e` | Build, then Playwright in Chromium and WebKit |
| `npm run test:functions` | Typecheck, lint and unit tests of the Edge Functions (Deno) |
| `npm run db:start`, `db:stop` | Small local Supabase stack, needs a Docker-compatible runtime |
| `npm run test:db` | Against the local stack: pgTAP, generated types up to date, data layer (`tests/db/`) |
| `npm run db:types` | Write `src/lib/database.types.ts` from the local database, after every migration |
| `npm run secrets:generate` | Create `supabase/functions/.env`, never overwrites it |
| `npm run secrets:copy-dispatch` | Copy `DISPATCH_SECRET` to the macOS clipboard |
| `npm run icons` | Render the PNG icons from `public/icon.svg` and `assets/icon-maskable.svg` |

First e2e run on a machine: `npx playwright install chromium webkit`.

## Structure

- `shared/`: pure logic, no React and no DOM. The app and the Edge Functions both use it, so files that
  the functions import need `.ts` in their relative imports, and their packages also belong in
  `supabase/functions/deno.json` with the version of `package.json`.
- `src/app/`: routes and layout choice (`useLayout.ts` holds the only phone/Mac media query)
- `src/app/routes.tsx`: every address of the app. Pages that the first screen does not need are lazy, and
  `lazyPages.ts` loads them soon after the start, so that they also open offline.
- `src/app/layers.ts`, `LayerStack.tsx`: details, search and sheets open on top of the page they come from,
  which stays mounted below them. Link to them with `LayerLink`, close them with `useLayer()`, and move
  between the pages of one sheet with `useSheetPages()`.
- `src/features/`: one folder per feature
- `src/features/calendar/phone/`: the iPhone calendar. The address holds the date, and scrolling changes
  it (`src/lib/useScrollIndex.ts`). Scrollers place months and days at positions that never change and
  render only those near the screen, because iOS jumps when content is added above.
- `src/features/calendar/mac/`: the Mac calendar. `EventGrid.tsx` (month, week, day) is the only file that
  imports FullCalendar 7. `useMacFiles.ts` loads it together with the item popover, and never on an
  iPhone. Every item has a `data-entry` with the id and the occurrence, and `openEntry` in
  `MacCalendar.tsx` opens it. `openItem.ts` is what the calendar and the open item know about each other.
  A month is one long scroller of all weeks (`useMonthScroll.ts`, `shared/weekGrid.ts`), and
  `useShownDate.ts` decides which day is shown when the address, the scrolling and an open item differ.
- `src/features/calendar/mac/MacShell.tsx`: the sidebar, toolbar and messages around the calendar and around
  Tasks on a Mac. `useMacPage.ts` has what both do with open items and shortcuts. Each page draws its own
  shell, so what has to survive the change (sidebar, highlighted calendar, last day) lives outside of React.
- `src/features/tasks/`: the Tasks page. `useTaskList.ts` holds the list for both layouts, `TasksPage.tsx`
  draws it on a phone and `MacTasks.tsx` on a Mac. The rules for groups, order, filters and counts are in
  `shared/taskList.ts`, and `shared/keptTasks.ts` keeps a ticked row in its place for a moment. How the list
  is sorted and filtered is stored on the device (`taskPreferences.ts`) and removed at the end of the session.
- `src/features/items/`: details and the add/edit form. `draft.ts` turns an item into what the form holds
  and back into what `save_item` gets. The rules for dates, repeating and alerts are in
  `shared/schedule.ts`, `shared/repeatChoices.ts` and `shared/alertChoices.ts`. `useItemForm.ts` holds the
  form and saves it for both layouts: `ItemSheet.tsx` draws it on a phone, and `mac/ItemPopover.tsx` beside
  the item on a Mac, or in the panel of a day.
- `src/components/`: UI used by several features. Every short message uses `useNotices()` and `NoticeBar`.
- `src/data/`: queries and mutations (TanStack Query), the only code that reads or writes calendar data.
  Pages get it from `useCalendarData()`: `items` without those of hidden calendars, and `allItems` with them,
  marked `isHidden`, for Tasks and its badge only. The Supabase client for mutations comes from
  `useAppClient()`.
- `src/features/notifications/`: this device and the others (`pushDevice.ts`, `DeviceList.tsx`), and
  `AlertOnReturn.tsx`, which guesses the tapped notification on iOS (rules in `shared/dueAlerts.ts`).
  `useAlertNotice.ts` tells the item form that its alerts will not arrive (rules in `alertNotice.ts`). The form
  gets the device from `usePushDevice()`.
- `src/lib/`: browser helpers, including `appUpdater.ts` (service worker registration and updates)
- `src/styles/tokens.css`: design tokens for light and dark, exposed to Tailwind in `index.css`
- `src/app/backend.ts`: creates everything that talks to Supabase
- `src/sw.ts`: service worker, including push and notification taps
- `supabase/migrations/`: the only place for schema changes; `supabase/tests/`: pgTAP
- `supabase/functions/<name>/index.ts`: Edge Functions (Deno); `_shared/`: their common code, with
  its tests next to it. Dependencies are inline `npm:` imports with exact versions. A function that
  imports from `shared/` needs the `import_map` line that `dispatch` has in `supabase/config.toml`.
- `supabase/functions/_shared/dispatcher.ts`: sends the alerts. Cron wakes it through
  `private.invoke_dispatch_if_needed()`. Its rules are in SQL (`*_dispatch_notifications.sql`), and
  `tests/db/dispatch.test.ts` runs it against the local database.
- `tests/e2e/`: Playwright with a mocked Supabase; unit tests sit next to the code they test

## Rules

- TypeScript is strict. No `any`.
- No secrets in code, logs or tests. Never give a secret a `VITE_` prefix: those values are public.
  Do not read `.env*` files other than `.env.example`.
- Server secrets live in `supabase/functions/.env` (ignored by Git), the Edge Function secrets and
  Supabase Vault, never in the hosting provider of the web app. Never replace the VAPID keys: every
  device would have to subscribe again.
- Never log or return push endpoints, their keys or notification text. Do not filter by endpoint in
  a request from the browser, because the URL ends up in server logs.
- New tables need row level security, explicit grants (none for `anon`) and pgTAP tests.
- Never edit a migration that is on `main`. Add a new one.
- Deploy `dispatch` before a migration that changes how cron or the dispatcher RPCs work.
- An alert is a row of `notification_jobs`, one for each occurrence and time. It stays after it was sent, so
  that the alert is not created again. Only `save_item_jobs`, `claim_jobs` and `finish_job` change those rows, and
  a job is sent only while `jobs_rev = rev`.
- What wakes the dispatcher and what it claims is decided in one place, `private.get_job_step()`. A job that
  wakes it but cannot be claimed would do so every minute.
- Conditions of a query with `for update skip locked` must be about the locked row itself (not a second copy of
  it from a view or join), or two dispatchers can claim the same job.
- `dispatcher.ts` must load in Node.js for its tests: no `npm:` imports, also not through types.
- Users never write `user_id`, `rev`, `jobs_*` or timestamps: list the writable columns in the grants.
  New functions are open to everyone until `revoke all ... from public, anon, authenticated, service_role`.
  Security definers live in the `private` schema with an empty `search_path`.
- Change items through the RPCs (`save_item` and the others). They check `expected_rev` and answer
  `PT409` for a conflict and `PT404` for something that is gone.
- `items.rrule` has one spelling per rule: `private.is_rrule` in SQL and `shared/repeatRule.ts` must
  agree, and so must `private.is_occurrence` and `shared/recurrence.ts` (`tests/db/occurrences.test.ts`).
- The API returns at most 1000 rows without an error, also of embedded rows. Read lists with `readAll`,
  which pages by key. Read items before their reminders and states, so that a race ends in a conflict.
- States after the UNTIL of a series stay in the database for undo. Only dates that are occurrences count.
- Use publishable and secret keys, not the legacy `anon` and `service_role` keys.
- `supabase db push` works on the local database unless `--remote` is given. Never run
  `supabase config push`, because `supabase/config.toml` describes the local stack.
- A form with changes uses `useDiscardGuard`. When saving fails, it stays open with everything typed in it.
- A schedule, timezone or alert that the user did not touch goes back exactly as it was stored: an item
  from another timezone would move.
- The query cache holds only what the server confirmed. Taps that wait for an answer are laid over it
  while rendering, so a failure needs no rollback.
  A `rev` in it always comes with the fields, reminders and states of that `rev`.
- Fields need a font of at least 16 px, or iOS zooms in.
- All-day dates are plain `YYYY-MM-DD` values. Never turn them into a UTC midnight timestamp.
- Pure logic goes in `shared/`, with unit tests. `npm test` repeats them in three timezones. Pass the
  current time and the timezone as arguments.
- The week starts on Sunday. A series on several weekdays of every 2 weeks also has weeks, which move along
  with it: when they do not start on Sunday any more, its rule says so with `WKST`. It is left out when weeks
  from Sunday give the same dates (`toStoredRule()`), and never counts when states move.
- Motion is decoration on top of the final state: change the state first, then play a scene
  (`src/lib/motion.ts`). Old content moves as inert `data-ghost` copies that a timer removes. Never wait for
  an animation event, and never block input. E2E selectors must skip `[data-ghost]`.
- Animate transform and opacity only. The one exception is `Reveal`, which unfolds rows by their height.
  The spring is in `shared/motionCurves.ts` and in `index.css`, and both must agree. Its y values stay
  between 0 and 1, or WebKit animates on the main thread. With reduced motion there are only short fades.
- A scene waits until its first frame is painted and then plays all together, or WebKit skips its fastest
  part. It cuts off the end too, so movements have a short tail. Call `scene.play()` for what closes or was
  let go of by a finger. Measure everything before the first change, and animate few elements: each one is
  a layer.
- New pages and sheets get their motion from `LayerStack`. For the rest there are `Reveal`, `useExitMotion`,
  `useRowMotion` and the classes `press`, `press-row` and `press-item`. `calendarMotion.ts` finds its parts by
  `data-part`, `data-row`, `data-month` and `data-small-month`.
- Nothing opens on top while the address is already another one than the page that is drawn, as after the
  first of two quick clicks (`LayerLink`, `openOnTop` in `MacCalendar.tsx`). The second one could not close.
- Call `announceTraversal()` before code goes back in the history, or it counts as an iOS edge swipe.
- Times are entered with `TimeWheel`, never with a native time field. On a Mac they are typed, in our own
  text fields (`mac/TypedField.tsx`, rules in `shared/typedTimes.ts`), as native ones follow the system.
- On a Mac, an item saves itself when it is left (`useAutoSave.ts`), and stays open when that fails. What
  was clicked outside goes on after that, through `closeOpenItemFor`. Nothing can be dragged while the
  open item has changes. A new item that nobody touched is saved by Return, or when its times were
  marked in the calendar, and dropped otherwise.
- One occurrence of a series is edited and deleted through `src/data/occurrences.ts`, with the scope
  `this_only` or `all_future`. The form starts from `getEditedItem()`, asks for the scope with
  `useScopeQuestion()`, and offers only `all_future` when the repeating itself was changed. `ItemForm` draws
  that question, above both layouts.
- While an occurrence is open on a Mac, only that one shows the changes (`aloneKey` of `OpenItem`), and the
  others stay as they are stored. A single or new item shows all occurrences of a repeating that was just
  chosen. The open one keeps its address until the calendar has the saved one, or it shows twice.
- A question that a click outside brings up waits for the end of that click (`waitForClick`). Between
  mousedown and mouseup it would take the click away. `ActionSheet` looks like a sheet on a phone and like a
  small dialog on a Mac, where a click beside it is no answer.
- After a try to save an occurrence without an answer, the old address can belong to another occurrence.
  `locateOccurrence()` asks the server where it is, and nothing is deleted when that is not certain. The
  mutations of `occurrences.ts` remember failed saves for that, because the form can be closed by then.
- An occurrence that is gone already was deleted by us only when one of our requests can have done it
  (`deleteOwn` in `items.ts`). Undo would double what another device has made of it otherwise. An edit leaves
  the same behind, but the item that it creates has the `rev_changed_at` of the series as its `created_at`.
- Whoever keeps the address of an occurrence for later, such as a selection or a Retry, keeps
  `countReplacements()` from that moment with it, and anew each time that it is chosen.
  An address from outside is looked up once, when its page opens. After another rule, the later occurrences are
  unknown (`hasMovedAlike()`), and nothing is sent or opened for them.
- A tap that completes a task shows at once, but is sent after what is being saved for its item
  (`waitForSaves`), to where its occurrence is then. When the answer to such a save was lost, taps on a list
  from before that are never sent (`rememberLostSave`).
- A list that has a save already is not shown before the answer to that save (`waitForSavesIn`), or a tap on it
  would move along a second time. After a save that was lost and tried again, taps from before are refused too.
- Change the end of the repeating with `setRepeatUntil()`, because a start that moves can push it along for a
  while (`chosenUntil`).
- Without a date in the address, a series opens at the first occurrence that is left (`getFirstOccurrence()`).
- The address of a form has the occurrence too (`getEditPath`). `ItemEditor` keeps the item and the occurrence
  that it was opened with, whatever the list says later.
- The database decides which completions move with an occurrence. After a change, both items are read again
  and stored in one step. Never calculate the states in the app, except to delete or restore one occurrence.
- An occurrence can get another item or date. `replacedOccurrences.ts` remembers that until the end of the
  session, and a page that shows an occurrence takes its address from `useCurrentOccurrence()`. The details
  also put the new one into the address, so that it is still right after a reload. What waits while something
  is saved finds its occurrence again with `followReplacements()`.
- A form belongs to one address: `ItemEditor` gets a new `key` with the item or the occurrence in it.
- A question that nobody can answer has to end as Cancel, also when its page is gone or below another one
  (`isUsable` of `useLayer()`). Otherwise a dragged occurrence stays on its way, and all later drags wait.
- An item with repeats has no alert at a fixed time.
- `tests/e2e/series.ts` does with a series what the SQL does. `tests/db/mock.test.ts` compares both.
- Delete the version of an item that the user sees, never a newer one from the cache.
- Backspace and Delete never delete an open item, wherever the focus is. Only its button does. They delete
  the selected item of the calendar while nothing is open.
- A version from another device goes into the open form with `reset`, never with a new `key`: the focus, the
  cursor and the open fields stay. Where a button goes away, the focus moves to what it has opened.
- Ask `isComposing()` before Return or Escape does something, and ignore `event.repeat` for Return.
- Tasks shows the tasks of hidden calendars faded and counts them apart, in the groups and in the badge.
- Every row of Tasks has the same `data-entry` as in the calendar. Its popover stays where it is when the row
  leaves the list, and a new task opens at the Add button (`usePopoverPlace.ts`).
- A shortcut that comes before the page of the new address is drawn waits for it, except for Delete.
- FullCalendar only draws. It gets local times as if they were UTC, and `shared/calendarBlocks.ts` turns
  items into blocks and drags into schedules. Use `@fullcalendar/react` 7 only: no v6 packages, no premium
  plugins, no rrule plugin. While something is dragged, its list of events must not change.
- The weeks of a Mac month have places that never change, and FullCalendar draws only some of them. Every
  change of the drawn weeks builds all their rows again, so it waits for the end of the scrolling where it
  can, is a transition before that, and never happens during a drag. Scrolling must not render
  FullCalendar: what changes with it, such as the shown month and the highlighted calendar, reaches the
  days and items through a context.
- The drawn weeks are a layer of their own, or Safari takes long to paint a number again. Messages lie on
  top of a month, because another height draws everything again.
- The address follows the scrolling of a Mac month with `replace`, and that must not scroll. Only a new
  `request` of `useShownDate` goes to the first week of a month.
- FullCalendar remembers the places of the days when the button goes down, long before a drag starts. From
  then until the drop, the drawn weeks and the items stay as they are and nothing scrolls by itself. What
  comes meanwhile goes through `whenReleased` (`useDragCancel.ts`).
- The keyboard and screen readers find only the weeks in sight (`useMonthRows.ts`). A key never changes an
  item that cannot be seen.
- A dragged item is saved with `moveItem` of `useCalendarData()`, and an occurrence of a series with
  `moveOccurrence`, which asks for the scope. The calendar keeps its old list until the items know about the
  move, or the item jumps back for a moment. An item that is dragged again before that starts from its last
  move (`ownMove` in `EventGrid.tsx`), and the question about the first drop of an occurrence is dropped.
- The service worker keeps the `EventGrid-*` files only on a Mac, which asks for them
  (`src/lib/macFiles.ts`). Code that only a Mac needs belongs in that chunk. Load it with
  `await import()`: with `.then()`, the build does not report styles that fail.
- The service worker caches app files only. Never cache API responses.
- Every push must show a notification, or iOS takes the permission away. Ask for permission only in a
  tap handler, with nothing awaited before it.
- A form with alerts says when they will not arrive: everywhere when no device is registered, and otherwise
  only on a phone or tablet that is not on, unless it was turned off there on purpose (`wasTurnedOff()`, which
  signing out does not count as). A computer says nothing while another device is registered, and neither does
  Safari on an iPhone, where that can be the installed app. Never claim that there is no device when the list
  could not be read. Only alerts that are still to come count (`useAlertTimes.ts`).
- After saving, wait for `waitForScreen()` before a form closes: the cache tells the screen a moment later, and
  the calendar would show the old item in between.
- The sample data of the e2e tests has a registered iPhone, or every form with an alert would show that notice.
- Pushes are declarative (`web_push: 8030`), because iOS often does not tell the service worker about
  a tapped notification. The system opens `navigate` itself, so that URL must be absolute.
- iOS does not say either when a tap brings an installed app back that is still open. `AlertOnReturn` then
  opens the item of the last alert that was due meanwhile, after waiting up to a second for the items to be
  read again. It can be wrong, so it never replaces what the user has opened, also during that second, and
  never opens over a sheet or what `useUnfinished()` reports. Whatever else waits for the user has to report
  it too. `OPEN_PATH` from the service worker is certain and wins.
- An alert is sent when its time is not before the minute of saving. `shared/passedAlerts.ts` tells the user
  which ones are not, and must agree with the database. An alert that comes at the same time as before the
  change can have been sent already, so nothing is said about it.
- Never reload the page for an update unless the user pressed Update in that tab.
- Colors come from the tokens. The look is a classic flat calendar: no cards, gradients, glass or
  heavy shadows. UI text is in English.
- Fix the cause of a failing test. Do not disable, skip or weaken tests to get a pass.
