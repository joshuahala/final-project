# PWA and Offline Plan

**Goal:** Timefulness is installable. You can view cached history offline, add, edit, and delete events offline, and the changes sync when you reconnect. AI features are disabled offline. Auth stays as it is, apart from the offline tweaks below.

**Split:** three PRs, each shippable on its own. The order is deliberate: the server change goes first because it is the foundation, the offline core is the biggest piece, and the PWA shell comes last because a service worker is the riskiest to ship early (stale caches).

| PR | Depends on | Size | Ships alone? |
|---|---|---|---|
| 1. Server idempotency | none | about 1-2 hrs | Yes |
| 2. Offline data layer | PR 1 | about 1 day | Yes (offline after first load, no install yet) |
| 3. PWA shell | PR 2 | about 2-3 hrs | Yes |

---

## PR 1: Server support for idempotent sync

**Purpose:** Make retried creates safe. This has no UI change.

**Changes**
- `db/schema.sql` and a migration: add `client_id uuid` to `event`, nullable, with a unique index. Existing rows stay `NULL`.
- `server/src/index.ts` events routes:
  - `POST /events` and `POST /ai/events` accept an optional `client_id`. If a row with that `client_id` exists, return it with 200 instead of inserting.
  - Return `client_id` in event responses.
  - Confirm `duration` is computed server-side, not trusted from the client.
  - Make `DELETE /events/:id` return 204 when the row is already gone (idempotent), and keep a real 404 for `PUT` on a missing row.
- `client/src/lib/api.ts`: add `client_id?: string` to `EventInput` and `client_id` to `TimeEvent`. Nothing sends it yet.
- Sliding token expiry (`server/src/auth.ts`, `client/src/lib/api.ts`):
  - The token payload carries both the issue time of the original login (`iat`) and the current expiry.
  - In `requireAuth`, if the token is more than 1 day old, issue a fresh token and return it in an `X-Refresh-Token` response header. The new token keeps the original `iat`.
  - Cap the total session at 90 days from the original login. Past the cap, the token is not refreshed and expires normally.
  - The client's `request()` stores the header value with `auth.setToken(...)` when present.
  - Old-format tokens (`expires.signature`) still verify until they expire, so existing logins keep working.
  - Tests: refresh happens after the threshold and not before, `iat` is preserved, no refresh past the cap, and tampered tokens are rejected.

**Test plan**
- POST the same `client_id` twice and get one row.
- DELETE twice and get 204 both times.
- Existing flows are unchanged. Old rows with `NULL` don't violate the unique index.

**Risk:** low. The change is additive and backward compatible. Run the migration on Supabase before deploying the Lambda.

---

## PR 2: Offline data layer (cache, outbox, sync)

**Purpose:** The app works without a network. The service worker comes in PR 3, so in this PR you can verify it with DevTools "Offline" on a page that is already loaded.

**New files**
- `client/src/lib/outbox.ts`: the persisted outbox in IndexedDB. Operations are `create`, `update`, and `delete`, keyed by event identity (`client_id`, plus server `id` once known). It provides the coalescing rules:
  - edit a pending create: rewrite the create
  - delete a pending create: remove it
  - edit a synced event: one update per event, last write wins
  - delete a synced event: replaces any queued update
- `client/src/lib/sync.ts`: the replay loop.
  - Replay in order, creates first, then updates and deletes.
  - Remove each entry on success, then invalidate `['events']`.
  - Network error or 5xx: keep it and retry on reconnect.
  - 401: pause the sync and show login. Never discard entries.
  - 404 on update or delete: drop the entry.
  - 400: mark it `failed` so the user can retry or discard.
- `client/src/lib/useOnline.ts`: a hook over TanStack's `onlineManager`, plus request-failure detection, not just `navigator.onLine`.
- `client/src/lib/mergedEvents.ts`: a selector that applies the outbox over cached server events (added, edited, hidden or struck deleted). It returns a `syncState` flag per event: `synced`, `pending`, or `failed`.

**Changed files**
- `client/src/App.tsx`: set up the persisted query client with an IndexedDB persister (`@tanstack/react-query-persist-client` and an async persister), a long `gcTime`, and `networkMode: 'offlineFirst'`. Trigger the sync on mount, on reconnect, and after each outbox change. Prefetch the last 90 days of events and the categories on startup and reconnect, so offline history works.
- `client/src/lib/useDayData.ts` and `client/src/lib/eventStats.ts`: read through the merged selector. This includes `['events','all']` so the stats pages work offline.
- `client/src/components/EventForm.tsx`: save and delete write to the outbox instead of calling the API directly. New events get a `crypto.randomUUID()` `client_id`. Editing and deleting work on any event, including pending ones. The form no longer waits on the network.
- `client/src/components/DayView.tsx`, the History page, and the event lists: show a "not synced" badge on pending items and a failed state with Retry and Discard.
- `client/src/components/AuthGate.tsx`: if `/session` fails with a network error and a token exists, treat the user as signed in. Show login only on a real 401. After re-login, resume the sync.
- `client/src/components/SettingsMenu.tsx`: sign-out also clears the persisted cache and the outbox. If unsynced changes exist, confirm first.
- `client/src/components/AiLogDialog.tsx` and `client/src/pages/AskAI.tsx`: disable offline with a short message.
- `client/src/components/CategoriesDialog.tsx`: disable creating, editing, and deleting categories offline. Categories are read-only offline.
- A small header "N pending" indicator, and a toast on a successful sync.

**Test plan** (DevTools Offline, plus slow 3G)
1. Load the app online, go offline, and browse Today, History, and the stats pages.
2. Add an event offline, edit it, and delete another. Reload while offline and confirm the outbox persists.
3. Reconnect and confirm one create request (not one per edit) and no duplicates.
4. Drop the connection after the request is sent but before the response arrives, and confirm no duplicate.
5. Expire the token while offline, then reconnect, log in, and confirm the sync resumes without data loss.
6. Sign out with pending changes, and confirm the warning and the clearing of local data.

**Risks and mitigations**
- Cached ranges only: the 90-day prefetch plus the `all` events cache covers it. Anything older shows a "not available offline" message.
- Merge-selector bugs would hide or duplicate events. Unit-test `outbox.ts` and `mergedEvents.ts`, including coalescing. This is the highest-value place for tests.
- Time zones: send ISO strings as now.

**As built (differences from the plan above):**
- No 90-day prefetch window. The full event list (`['events','all']`) is saved on the device and kept fresh in the background, and day views are served from it when it is newer than their own query, so every day works offline.
- The outbox is applied by a pure `mergeEvents` function (`outboxLogic.ts`); the query cache only ever holds server data.
- Entries are only cleared after the app has re-fetched fresh server data, so a lost connection mid-sync can't make an edit appear to vanish.
- Tests use Node's built-in runner with `tsx` (like the server). Vitest 4.1.12 failed to run even a trivial test in this environment.
- Added after code review:
  - Creating an event is an upsert on `client_id`, so a retry after a lost response can't make a duplicate. Deleting a create that may already have reached the server sends `DELETE /events/by-client/:clientId`; the entry is marked `attempted` (saved to disk before the request) so we know when that is needed.
  - The outbox is stored one IndexedDB key per entry and synced across tabs with a `BroadcastChannel`. A Web Lock (`timefulness-sync`) lets only one tab sync at a time. An epoch counter stops a sync that was running during sign-out from bringing entries back.
  - Only 400/422 mark an entry as failed. Everything else (403, 5xx, network) is retried, so a hiccup never strands an edit.
  - `onlineManager` is set from `navigator.onLine` at startup (TanStack assumes online). The app asks the browser for persistent storage. Only categories and the full event list are saved to disk.
  - CI now runs the client and server tests and typechecks the test files.
- `GET /events` now pages through results; Supabase caps a response at 1000 rows, which would have silently truncated the "all events" request. Event create/update with a deleted category now returns 400 instead of 500.

---

## PR 3: PWA shell

**Purpose:** Make it installable and let it open instantly with no network.

**Changes**
- `client/package.json`: add `vite-plugin-pwa`.
- `client/vite.config.ts`: configure the plugin with `registerType: 'prompt'`.
  - Precache the built assets and fonts.
  - Use `navigateFallback: '/index.html'` with `/api` excluded (`navigateFallbackDenylist: [/^\/api/]`).
  - Don't runtime-cache `/api` in the service worker. The TanStack cache and outbox own data, and two cache layers would cause stale data.
  - Disable the service worker in dev (the plugin's default).
- Manifest: `name`, `short_name`, `display: standalone`, `start_url`, `theme_color`, `background_color`, and a `scope`.
- `client/public/`: icons at 192, 512, and a maskable 512, plus an `apple-touch-icon`. These need a source image, or placeholders generated from the favicon.
- `client/index.html`: `theme-color`, `apple-touch-icon`, and `apple-mobile-web-app-*` meta tags.
- Update prompt: a sonner toast "New version available, Reload", calling the plugin's `updateSW`.
- Deployment (`deploy/`, Lambda or CDN):
  - `sw.js` and the manifest must be served with `Cache-Control: no-cache`.
  - Hashed assets can be cached immutably.
  - `/api` must never fall back to `index.html`.
  - Check how the Lambda serves `dist/` and whether CloudFront sits in front, and adjust headers there.

**Test plan**
- Lighthouse PWA audit passes.
- Install on Android Chrome and on iOS (Add to Home Screen) and check the standalone launch.
- Airplane-mode cold start loads the shell, then the cached data from PR 2.
- Deploy a new build, and confirm the update toast appears and a reload picks it up.
- Confirm `/api` requests are never served from the service worker cache.

**Risks:** stale service worker (mitigated by the prompt flow and no-cache headers on `sw.js`) and iOS storage eviction (mitigated by installing to the home screen). To roll back, publish a build with the plugin's self-destroying service worker (`selfDestroying: true`).

**As built:**
- `vite-plugin-pwa` 2.0 with `registerType: 'prompt'`; `UpdatePrompt` shows a sonner toast with a Reload button. Nothing reloads on its own.
- Placeholder icons (a white clock on the brand purple) come from `client/scripts/make-icons.mjs`. Replace the PNGs whenever real artwork exists. The artwork stays within the center 80%, so one image serves as the maskable icon too.
- Express sends `no-cache` for everything except `/assets/*` (`immutable`, 1 year). A request for a missing file with an extension returns 404 instead of `index.html`. Checked by running the built server and curling the routes.
- `/api` is not touched by the service worker (not precached, excluded from the navigation fallback).
- Not yet checked on a real device: Lighthouse, installing on Android/iOS, an airplane-mode cold start, and the update toast after a second deploy.

---

## Out of scope

- Auth redesign: auth stays a single shared password. If other users are added later, the cache keys, the outbox, and the unique `client_id` constraint all become per-user.
- Offline AI features and offline category management.
- Background Sync and push notifications.

## Production hosting (checked with the AWS CLI)

- `timefulness.click` is CloudFront distribution `EAU0WNVYTFQR2`, with the Lambda Function URL (`time-tracker`, us-west-2) as its only origin. There is one default behavior and no path-specific behaviors.
- The cache policy is `Managed-CachingDisabled` (TTL 0), and the origin request policy forwards all viewer headers except Host. CloudFront never caches responses, so it will not serve a stale `sw.js` or `index.html`. No CloudFront changes are needed for the PWA.
- `Compress` is off, so JS and CSS are not compressed at the edge. Optional improvement: enable compression, or add the `compression` middleware in Express. Since CloudFront never caches, every asset request hits the Lambda until the service worker precaches them.
- No custom error responses are configured, so SPA routing relies entirely on the Express fallback.
- Consequence for PR 3: caching headers come only from Express. Set `no-cache` on `sw.js`, the manifest, and `index.html`, and `immutable` on `/assets/*`. With `CachingDisabled`, those headers still reach the browser, so the browser cache does the work. Fix the SPA fallback to return 404 for paths with a file extension.

## Open questions

1. ~~How does production serve the frontend?~~ Answered above: Express on Lambda behind CloudFront with caching disabled.
2. Is there a source image for the app icon, or should placeholders be generated?
3. ~~Should sliding token refresh be included in PR 1?~~ Decided: yes, with a 90-day absolute cap.
