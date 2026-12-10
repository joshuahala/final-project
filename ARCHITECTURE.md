# Timefulness: Architecture

How the app is built today: structure, tech stack and design. For the product goals see `README.md`.

## Overview

Timefulness is a time-logging web app. You record what you did (an *event*: description, start, end, category), review days and history, see reports, and can log or query by talking to an AI. It is an installable PWA that works offline: you can browse saved data and add, edit and delete events with no connection, and the changes sync when you are back online.

```
Browser (React PWA)
  |  service worker, saved data + outbox in IndexedDB
  |  sign-in with Supabase Auth; sends the access token with every /api call
  v
CloudFront  (timefulness.click, caching disabled)
  v
AWS Lambda  (Express app via Lambda Web Adapter; serves /api and the built React app)
  |-- Supabase Auth     verifies the user's token
  |-- Supabase Postgres  reads and writes as that user (row level security)
  `-- OpenAI             "Log with AI" and "Ask AI"
```

One server serves both the API (`/api`) and the built client, so the browser sees a single origin and no CORS is needed in production.

## Repository layout

```
client/      React app (Vite)
  src/pages/        Today, History, Reports, BalanceRadar, EventNames, EventSummary, AskAI
  src/components/   DayView, EventForm, AiLogDialog, CategoriesDialog, AuthGate, SettingsMenu,
                    OfflineSync (sync status and triggers), SyncBadge, UpdatePrompt, ui/ (shadcn)
  src/lib/          api, session, outbox*, sync, persist, useDayData, dayEvents, eventStats, time, ...
server/      Express API
  src/index.ts      routes, static file serving, cache headers
  src/auth.ts       token check middleware
  src/supabase.ts   Supabase clients and token verification
  src/ai.ts         "Log with AI" (day text to proposed events)
  src/ask.ts        "Ask AI" (model-written read-only SQL)
  scripts/          run-tests.mjs, e2e-isolation.mjs (manual two-user check)
db/schema.sql       tables, constraints, row level security, AI query function
deploy/             Lambda packaging (package-lambda.mjs) and start script (run.sh)
.github/workflows/  ci.yml (pull requests), deploy.yml (push to main)
Dockerfile          alternative single-image build (the live deploy uses the Lambda zip)
```

## Tech stack

| Area | Choice |
|---|---|
| Client | React 19, TypeScript, Vite 8, React Router 7 |
| UI | Tailwind CSS 4, shadcn/ui on Base UI, lucide icons, recharts, sonner toasts, react-hook-form with zod, date-fns, next-themes (dark mode) |
| Data fetching | TanStack Query 5 with a persisted cache (idb-keyval in IndexedDB) |
| PWA | vite-plugin-pwa (Workbox), prompt-based updates |
| Auth | Supabase Auth, email and password (`@supabase/supabase-js`) |
| Server | Node 22, Express 5, TypeScript, zod |
| Database | Supabase Postgres, row level security |
| AI | OpenAI chat completions (default model `gpt-4o-mini`, overridable by environment variable) |
| Hosting | AWS Lambda (Function URL) behind CloudFront, region us-west-2 |
| CI/CD | GitHub Actions: CI on pull requests; deploy to Lambda on push to `main` using an OIDC role (no stored AWS keys) |
| Tests | Node's built-in test runner through `tsx` |
| Lint | oxlint (client) |

## Data model

`category(id, description, color, user_id)` and `event(id, description, start_time, end_time, duration, category_id, source, client_id, user_id)`.

- `event.duration` is minutes and a check constraint keeps it equal to `end_time - start_time`; `end_time > start_time` is enforced.
- Times are `timestamptz`. The client sends ISO strings and uses the device's local day for day boundaries.
- `source` is `manual` or `ai`. `client_id` is a UUID the client picks when it creates an event, so a retried create can't make a duplicate.
- Every row has a `user_id` (the owner). Row level security lets a signed-in user read and write only their own rows.
- Uniqueness today: category `description` is still unique across all users, and `client_id` is unique across all users; per-user versions `(user_id, description)`, `(user_id, id)` and `(user_id, client_id)` exist beside them. The create is an upsert on `(user_id, client_id)`.

## Server

All routes are under `/api`. Everything except `/api/health` requires a signed-in user.

| Route | Purpose |
|---|---|
| `GET /health` | health check (used by the deploy smoke test) |
| `GET/POST /categories`, `PUT/DELETE /categories/:id` | categories (deleting one that has events returns 409) |
| `GET /events?from&to` | events in a range (all events if omitted); pages through results because Supabase caps a response at 1000 rows |
| `POST /events` | create (upsert on `client_id` when given) |
| `PUT /events/:id`, `DELETE /events/:id` | edit and delete |
| `DELETE /events/by-client/:clientId` | delete the event created with that `client_id`; succeeds either way (used to cancel an offline create) |
| `GET/POST /goals`, `PUT/DELETE /goals/:id` | goals (one per category; a second goal for a category returns 409) |
| `POST /ai/parse` | turn free text about a day into proposed events |
| `POST /ai/events` | save the proposals the user approved (`source = ai`) |
| `POST /ai/ask` | answer a question about the user's data |

Request flow: the `requireUser` middleware reads the bearer token and verifies its signature locally against Supabase's public keys. It answers 401 for an invalid token and 503 if the token could not be checked (so the app does not sign people out during an outage). It then gives the route `req.db`, a Supabase client that carries the user's token, so every query runs under row level security. The server's secret key (which bypasses row level security) is used only for token verification and the AI query function.

Static serving: `index.html`, `sw.js`, the manifest and icons are sent with `no-cache`; hashed files under `/assets` are `immutable` for a year; a request for a missing file with an extension returns 404 instead of `index.html`; other paths fall back to `index.html` (single-page app).

## Client

- **Pages:** Today (the day view and the add-event form), History, Reports with sub-pages (balance radar, event names, per-name summary, Ask AI).
- **Auth:** `session.ts` wraps Supabase Auth. It remembers the signed-in user on the device, so the app still opens offline after the short-lived access token has expired. `AuthGate` shows the login form when nobody is signed in. A 401 from the server signs out. A failed token refresh (offline or outage) is treated as a network error, not as signed out.
- **Data:** `useDayData(day)` returns categories and the day's events. Events come from that day's query or from the full saved list, whichever is newer, and the outbox is applied on top.

### Offline layer

- **Saved data:** only the categories and the full event list (`['events', 'all']`) are written to IndexedDB (30 day limit), kept fresh in the background. Any day can be shown offline from the full list. The app asks the browser to keep its storage (`storage.persist`).
- **Outbox:** every change made on the device is queued, one entry per event, in IndexedDB (one key per entry). Rules live in `outboxLogic.ts` and are pure: editing a not-yet-synced create rewrites it, deleting one cancels it, repeated edits of a synced event collapse into one update, and a delete replaces an update. A `rev` counter detects an edit made while a request is in flight.
- **Merged view:** `mergeEvents` applies the outbox over the server's events and marks each as `synced`, `pending` or `failed`. The query cache only ever holds server data.
- **Sync (`sync.ts`):** sends creates, then updates, then deletes, one at a time, whenever the app opens, the connection returns, the app becomes visible, or every 30 seconds while changes wait. Network errors, 5xx, 403 and other unexpected statuses are retried; 401 stops and shows the login; 404 on an update or delete drops the entry; 400 and 422 mark it failed so the user can fix or discard it. Entries are cleared only after the app has refetched fresh server data. A create is saved as "attempted" before it is sent, so deleting it afterwards removes it from the server by `client_id` even if the answer was lost.
- **Several tabs:** changes are shared through a `BroadcastChannel`, and a Web Lock lets only one tab sync at a time. An epoch counter stops a sync that was running during sign-out from restoring entries.
- **Online state:** TanStack's online status is initialised from `navigator.onLine`, so a start while offline behaves like going offline later. AI features and category editing are disabled offline.

### PWA shell

`vite-plugin-pwa` generates the manifest and a service worker that precaches the built files and serves `index.html` for page navigations, except `/api`. API responses are never cached by the service worker (the query cache and outbox own the data). When a new version has downloaded, a toast offers "Reload"; nothing reloads by itself. Icons are generated from the logo (`client/scripts/make-icons.py`).

## AI features

- **Log with AI (`/ai/parse`):** the user types or pastes what they did. The server sends it to OpenAI with the user's categories and recent event names, using structured outputs, so the reply is validated JSON. The proposals are shown for review and edit; only approved ones are saved through `/ai/events`.
- **Ask AI (`/ai/ask`):** a loop of up to 6 steps in which the model calls a `run_sql` tool with one SELECT. The query runs through the database function `ai_query`, as a role that can only SELECT from `event` and `category`, with a 5 second timeout and a 200 row cap. The model's answer comes back with the SQL it ran. The system prompt carries the user's local date and time zone.

## Goals

A person can set one goal per category: "at least" or "at most" an amount of time, per day or per week, on chosen weekdays. The `goal` table stores `kind`, `period`, `minutes`, `days` (0 = Sunday ... 6 = Saturday) and a `start_date`; it is unique on `(user_id, category_id)` and rows are deleted with their category. The Today page shows a "Goals today" card (goals that count today, unfinished ones first). The Goals page (Reports > Goals) lists them with a progress bar; a goal's page shows the week day by day with a dashed line at the goal (or a weekly goal's even daily share), and how the last weeks went.

All progress rules are pure functions in `client/src/lib/goals.ts` (with tests): weeks start on Monday; time counts on the day an event started, in local time; days before the start date don't count, and a weekly target is scaled to the days that do count in the first week; an "at least" goal is judged against finished days (today is still in progress) while an "at most" goal is judged through the end of today. Past weeks are judged against the goal as it is now. Goals are online-only to edit, and saved on the device for viewing offline.

## Evening reminders (web push)

- **Settings:** each person has one `reminder` row (enabled, local hour, IANA time zone, last day sent) and one `push_subscription` row per device. Both are protected by row level security. The Settings > Reminders dialog asks for notification permission after a tap, subscribes the device with the server's public VAPID key, and saves the hour.
- **Service worker:** `client/sw/sw.ts` (built with vite-plugin-pwa `injectManifest`) keeps the precaching and SPA fallback and adds `push` and `notificationclick` handlers.
- **Hourly job:** an EventBridge Scheduler rule runs every hour on the hour. Lambda Web Adapter forwards that event as `POST /internal/send-reminders` (`AWS_LWA_PASS_THROUGH_PATH`), and the body carries the shared secret (`REMINDER_JOB_SECRET`). The job (`server/src/reminders.ts`) finds people whose local hour is their reminder hour, who haven't been reminded today and, unless they turned off "Skip the reminder if I already logged something today" (`reminder.skip_if_logged`, on by default), haven't logged an event today, and sends with `web-push`. Subscriptions the push service reports as gone (404/410) are deleted.
- **Set up on AWS:** add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `REMINDER_JOB_SECRET` and `AWS_LWA_PASS_THROUGH_PATH=/internal/send-reminders` to the Lambda, and create a schedule `cron(0 * * * ? *)` targeting the function with input `{"secret": "<REMINDER_JOB_SECRET>"}`.
- **Signing out** unsubscribes the device so the next person on it doesn't get the reminder. On iPhone, push only works after the app is added to the Home Screen.

## Daily mood

- One `day_mood` row per person per local day (`mood` 1-5, row level security). The server exposes `GET /api/moods?from&to`, `PUT /api/moods/:day` and `DELETE /api/moods/:day`; the data export includes it. The mood button next to "Add event" (`MoodButton.tsx`) shows the day's emoji and opens a five-face picker. Saves are optimistic but need a connection (no outbox); the day's mood is cached for offline reading.
- Reports > Mood Calendar (`MoodCalendar.tsx`) shows a month grid with each day's emoji (tap a day to open it in History), the month's average, and a count per mood. Moods are deliberately not shown on the History calendar.
- The evening reminder links to `/?mood=1`, which opens the picker on Today.

## Environments and configuration

- **Local:** `npm run dev` in `server/` (port 3000) and in `client/` (Vite proxies `/api` to the server). Settings live in the root `.env` (see `.env.example`): the server reads it, and the client build reads the `VITE_` variables from it.
- **Production Lambda variables:** `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `OPENAI_API_KEY`, plus runtime settings. (`APP_PASSWORD` and `SESSION_SECRET` from the old shared-password login are still set but no longer read.)
- **Build-time:** the deploy workflow builds the client with the public Supabase URL and publishable key from GitHub repository variables, and fails if they are missing.
- **Hosting detail:** CloudFront has caching disabled and does not compress; the browser cache and service worker do the caching, driven by the headers above.

## Testing

`npm test` in `client/` and `server/` runs every `*.test.ts` file. The client tests cover the outbox rules, storage and multi-tab behavior, sync, day selection, online state and token handling; the server tests cover the token middleware. `server/npm run e2e:isolation` is a manual check that two accounts cannot see or change each other's data: it runs the built server against the project in `.env`, so it is never part of CI. CI runs typechecks (including test files), tests and builds for both packages on every pull request.

## Known limitations

- New signups are turned off in Supabase; there is one account.
- Ask AI is not yet limited to the caller's own rows: any signed-in user's question can read every user's events.
- An event can still be attached to another user's category, and category names and `client_id` are still unique across all users.
- The saved offline data and the outbox are not tied to a user, so they would carry over if a different person signed in on the same device.
- Route handlers have no automated tests beyond the token middleware and the manual isolation script.
- The app icons are placeholders. The offline and install behavior has been verified by tests and builds, but not yet on real devices.
