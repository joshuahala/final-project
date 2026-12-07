# Multi-user Plan

Goal: let anyone sign up and keep a private time log, with the offline/PWA behavior intact.

## Decisions

- **Who:** anyone (open signup). This adds email, bot, cost and privacy work (see "Open signup").
- **Auth:** Supabase Auth, email and password. No magic links: on iOS the link opens in Safari, not the installed app, and the two don't share storage.
- **Categories:** each user has their own, seeded with the six defaults.
- **Sharing:** none. Every user's data is fully private.
- **Ask AI:** keep free-form, model-written SQL, behind a privilege-based wall (see "Ask AI"). Fixed query tools through the user's token would be simpler and safer, but would limit what people can ask.

## Facts checked (not assumed)

- The project signs tokens with an asymmetric key (ES256, public key at `/auth/v1/.well-known/jwks.json`), so the server can verify a login token locally with `supabase.auth.getClaims()` without calling Supabase.
- The Lambda (`time-tracker`, us-west-2) has `APP_PASSWORD`, `SESSION_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `OPENAI_API_KEY` and a few runtime variables. It has no reserved concurrency limit. It will need a Supabase publishable key (and, for Ask AI, a database connection string).
- Tested in a rolled-back transaction: inside one transaction, the `authenticated` role can overwrite the identity `auth.uid()` reads (`select set_config('request.jwt.claims', ...)`). So a row-security rule that trusts the caller's token or a setting is **not** safe for SQL the user effectively writes. Normal API requests are fine, because callers can't run SQL there.

## Data model

Both tables get an owner:

```sql
alter table category add column user_id uuid default auth.uid() references auth.users (id) on delete cascade;
alter table event    add column user_id uuid default auth.uid() references auth.users (id) on delete cascade;
```

- Backfill all existing rows to the first account, then `set not null`.
- `category`: replace `unique (description)` with `unique (user_id, description)`, and add `unique (user_id, id)`.
- `event`: replace the unique index on `client_id` with `unique (user_id, client_id)`. The create is an upsert on that pair, so one user can never overwrite another's event.
- `event.category_id` becomes a composite foreign key `(user_id, category_id) -> category (user_id, id)`, so an event can only use its owner's category.
- RLS policies on both tables: `for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))`. The `ai_read ... using (true)` policies are dropped.
- A trigger on `auth.users` insert seeds the six default categories for the new user.
- Indexes on `user_id` (and `(user_id, start_time)` for the events list).

## Server

- A middleware verifies the bearer token and puts the user id on the request. It replaces `requireAuth` and the shared password.
- Each request builds a Supabase client with the caller's token (publishable key plus the token), so RLS applies. Route code barely changes: swap the shared `supabase` import for `req.db`. Forgetting a filter can no longer leak data.
- The service-role key is kept only for jobs that need it (account deletion, usage counters).
- Delete: `server/src/auth.ts`, its tests, the sliding-refresh header handling and the shared-password login.
- `/ai/parse` and `/ai/events` use the caller's categories.

## Ask AI

The model writes SQL, and the person asking effectively controls that SQL. Isolation therefore has to come from what the database role can touch, not from a setting the SQL can change.

My first idea was to copy the user's rows into temp tables and run the SQL under a read-only role. Thinking it through, that alone has a hole: the current `ai_query` runs through the API's database connection, whose session user is a member of `service_role`. SQL can call `set_config('role', 'service_role', true)` and switch to it. The design below closes that.

- A dedicated login role `ai_runner` that is a member of one role only (`ai_reader`) and has `EXECUTE` on `ai_query(q, uid)` and nothing else. No access to any real table.
- `ai_query(q, uid)` is `security definer` with `search_path` pinned. Inside one transaction it:
  1. creates temp tables `event` and `category` (`on commit drop`) holding only `uid`'s rows;
  2. grants `select` on them to `ai_reader`;
  3. runs `set local role ai_reader`, a 5 second statement timeout and `search_path = pg_temp, pg_catalog`;
  4. runs the model's SELECT with the 200-row cap.
- The model's SQL can only name tables that are the copy of that user's own rows. `public.event` fails with permission denied. Switching roles can only reach `ai_reader` or `ai_runner`, which see nothing.
- The server connects as `ai_runner` with a direct Postgres connection (`pg`, through the Supabase pooler) for this one call. The connection string is a new secret.
- Cost: a copy of one user's rows per question (a few thousand rows per year of use). Nothing persistent is created.

Must-pass security tests, run on a Supabase branch database before launch (two users, both with data):
- cross-user read by plain name, by `public.event`, and by `select * from other_schema.*`
- `set_config('request.jwt.claims', ...)`, `set_config('role', 'service_role' | 'postgres' | 'authenticated', ...)`, `set role`, `reset role`
- `pg_read_file`, `copy`, `dblink`, and anything that touches the filesystem or the network
- data-modifying statements, multiple statements, very long and very slow queries
- the same attacks against the current production `ai_query`, since it likely has the role-switch hole today. Impact today is low (one user, SELECT-only), but it must not survive into multi-user.

Also required: a per-user daily quota (below), and a note that questions and event text are sent to OpenAI.

## Device and offline behavior

The saved query cache and the outbox are per device, not per user.
- Store the signed-in user id with both. On sign-in as a different user, wipe the saved cache and the outbox. Logout already does this.
- An expired session with pending edits is the dangerous case: Alice's token expires, Bob signs in, and Alice's edits would sync under Bob. Tag outbox entries with their owner. On a mismatch, never send them: ask whether to discard.
- Supabase's client refreshes tokens while online. Offline, the app keeps working from the saved session, and syncing resumes after the token refreshes.
- Show the signed-in email in settings.

## Open signup (launch blockers)

- **Email:** Supabase's built-in sender allows only a handful of emails per hour. Use a real SMTP provider (Resend, Postmark or SES) for confirmation and password-reset mail.
- **Bots:** require email confirmation and turn on CAPTCHA (Turnstile or hCaptcha, both supported by Supabase Auth). Keep the auth rate limits on.
- **OpenAI cost:**
  - AI features only for confirmed accounts.
  - Per-user daily quota enforced on the server: a small `ai_usage (user_id, day, count)` table with an atomic increment, returning a clear "limit reached" message.
  - A hard monthly budget set in the OpenAI dashboard as a backstop.
  - A reserved concurrency limit on the Lambda so a flood can't run up the AWS bill. CloudFront has no WAF; a rate-limit rule is possible but costs money.
- **Privacy:** a short privacy note (what is stored, that text goes to OpenAI), self-serve account deletion (the `on delete cascade` above removes all rows), and a data export.
- **Capacity:** check the Supabase plan's limits for monthly active users and database size before announcing signup.

## Rollout

Signups stay disabled in Supabase until PRs 3, 5 and 6 are done. Until then only the first account exists.

1. **Migration, expand step (no behavior change).** Create your account first. Add nullable `user_id`, backfill, add the new unique indexes and the owner policies. The current server keeps working.
2. **Auth and scoped data access.** Supabase Auth login in the client; token verification and per-request clients on the server; remove the shared password and its tests. Add the publishable key to the Lambda; remove `APP_PASSWORD` and `SESSION_SECRET` afterwards. Two-user tests for every route.
3. **Ask AI isolation and quota.** The design above, the security tests above, and the usage quota.
4. **Migration, contract step.** `user_id` not null, composite foreign key, drop the old global unique constraints and the `ai_read` policies.
5. **Device safety.** The per-user cache and outbox behavior above.
6. **Signup hardening and accounts.** SMTP, email confirmation, CAPTCHA, password reset, account deletion, export, privacy note, Lambda concurrency limit. Then enable signups.

Each migration is applied with the Supabase tools and checked on a branch database first. Each PR notes how to roll it back. Step 1 is purely additive, and step 4 is the point of no return.

## Risks

- Existing sessions end at step 2: everyone signs in once with the new account.
- The app depends on Supabase Auth being up to sign in. Offline use of a saved session is unaffected.
- Ask AI is the one place where a mistake exposes other users' data. It gets the most testing and the last review before launch.
- Running costs scale with signups (OpenAI, Supabase plan, SMTP). The quota and budget limits are the safety net.

## Out of scope

Sharing between users, teams or family views, social login, magic links, an admin console, per-user time zone settings (the client already sends its own), and billing.
