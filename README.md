# Timefulness

> Final Project and Report, CS 452 (Database Modeling Concepts)

## Project summary

Timefulness is an installable, offline-capable web app for logging what I do each day and seeing where my time goes. Events are stored per user in Supabase Postgres, shown as charts and reports by category, and can be logged or queried in plain English with AI.

- **Live app:** https://timefulness.click
- **Repo:** https://github.com/joshuahala/final-project
- **Class channel post:** [Teams post in "Report - Final Project"](https://teams.microsoft.com/l/message/19:b7a9fa30a7b445a086318d36000bc4af@thread.tacv2/1796950170576?tenantId=c6fc6e9b-51fb-48a8-b779-9ee564b40413&groupId=a934451f-d246-405c-b387-774fdd5b47c2&parentMessageId=1796950170576&teamName=CS%20452%20(Fall%202026)%20001&channelName=Report%20-%20Final%20Project&createdTime=1796950170576)
- **Share this repo as an example for future students?** no, don't share

## Demo

**Demo video:** [docs/demo.mp4](https://drive.google.com/file/d/1XO8dvxKADjb_Qta78OIIbjik5oW1zbmk/view?usp=sharing) (2 minutes)

The demo walks through logging events, Log with AI, reports, and some of the features.

## Why this project is interesting to me

This was a personal project I've been wanting to do for a while and I built it mostly for myself. I like keeping track of where my time goes and I wondered what it would be like to track everything I do in a day and then be able to categorize that data and look at it in different ways. I think that without adequate measurement it is easy to waste time away while still feeling busy. This application lets me log all my daily activities and then gives me helpful reports and insights from the aggregated data.

## Features

- **Log activities quickly.** Description, start and end time, and a category (Spiritual, Academic, Hobbies, Work, Recreation, Fitness, or your own).
- **Reports.** Percentage of time per category, balance radar, event-name summaries, heatmap, and day/week/month filters.
- **Goals.** One goal per category ("at least" or "at most" an amount per day or week) with progress bars.
- **Mood tracking.** A daily 1-5 mood and a month calendar.
- **Weekly report and friends.** A weekly summary that can be shared with friends by email.
- **Log with AI.** Describe your day in text and review the proposed events before saving.
- **Ask AI.** Ask questions about your data ("How much did I study this week?").
- **Evening reminders** by web push.
- **PWA.** Install to the home screen, browse saved data offline, and add, edit, and delete events with no connection. Changes sync when you're back online.
- **Multi-user** accounts with a demo account, and dark mode.

## Diagrams

### Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o{ CATEGORY : "owns"
    USERS ||--o{ EVENT : "owns"
    USERS ||--o{ GOAL : "sets"
    USERS ||--o{ DAY_MOOD : "records"
    USERS ||--o| REMINDER : "has"
    USERS ||--o{ PUSH_SUBSCRIPTION : "registers"
    USERS ||--o{ IGNORED_NAME_PAIR : "keeps"
    USERS ||--o{ AI_USAGE : "has"
    USERS ||--o{ SHARE : "shares as owner"
    USERS |o--o{ SHARE : "views as viewer"
    CATEGORY ||--o{ EVENT : "classifies"
    CATEGORY ||--o| GOAL : "has at most one"

    USERS {
        uuid id PK "Supabase auth.users"
    }

    CATEGORY {
        bigint id PK
        uuid user_id FK
        text description "unique per user"
        text color "UI palette name"
    }

    EVENT {
        bigint id PK
        uuid user_id FK
        text description
        timestamptz start_time
        timestamptz end_time
        int duration "minutes"
        bigint category_id FK
        text source "manual or ai"
        uuid client_id "idempotent offline create"
    }

    GOAL {
        bigint id PK
        uuid user_id FK
        bigint category_id FK "unique per user"
        text kind "at_least or at_most"
        text period "day or week"
        int minutes
        date start_date
    }

    DAY_MOOD {
        uuid user_id PK, FK
        date day PK
        smallint mood "1 to 5"
    }

    REMINDER {
        uuid user_id PK, FK
        boolean enabled
        smallint hour
        text time_zone
        boolean skip_if_logged
    }

    PUSH_SUBSCRIPTION {
        bigint id PK
        uuid user_id FK
        timestamptz created_at
    }

    IGNORED_NAME_PAIR {
        uuid user_id PK, FK
        text name_a PK
        text name_b PK
    }

    AI_USAGE {
        uuid user_id PK, FK
        date day PK
        int count "AI requests that day"
    }

    SHARE {
        bigint id PK
        uuid owner_id FK
        uuid viewer_id FK "set on accept"
        text status "pending or accepted"
    }
```

The diagram leaves out a few columns on purpose (for example the push notification keys and the friend's email address), since they are credentials or personal data. See `db/schema.sql` for the full definitions.

- Every row is owned by a user, and deleting a user deletes their rows (`on delete cascade`). Row level security lets a signed-in user read and write only their own rows.
- Each **Event** belongs to exactly one **Category**. The foreign key is `(user_id, category_id)`, so an event can only use a category owned by the same user.
- A **Category** can have many Events. Its `description` is unique per user, and new accounts are seeded with six default categories by a trigger on `auth.users`.
- `duration` is stored in minutes, and a check constraint keeps it equal to `end_time - start_time` (and `end_time > start_time`).
- `source` records whether the event was typed by hand (`manual`) or approved from an AI suggestion (`ai`).
- `client_id` is chosen by the client, so a retried create (offline sync) can't add a duplicate. It is unique per user.
- A **Goal** is an "at least" or "at most" amount of time per day or week for one category, on chosen weekdays. It is unique on `(user_id, category_id)` and is deleted along with its category.
- **Day mood** has one row per person per local day (mood 1 to 5).
- **Reminder** holds one settings row per person (evening, morning and weekly notifications), and **Push subscription** has one row per device.
- **Ignored name pair** remembers event names the user said are different, so they aren't suggested for merging again.
- `AI_USAGE` holds one row per user per day and enforces the daily AI limit. Only the server touches it.
- **Share** lets an owner send a weekly digest to a friend by email. The viewer has to accept, and `viewer_id` is filled in then. Only the server touches this table, and it has no policies, so the public keys can't read it.

### System design

```mermaid
flowchart LR
    User([User's browser<br/>React PWA<br/>service worker + IndexedDB outbox]) -->|HTTPS| CF[CloudFront]
    CF --> API[AWS Lambda<br/>Express + TypeScript<br/>serves /api and the React build]
    User -->|sign in| Auth[Supabase Auth]
    API -->|verify token| Auth
    API -->|queries as the user<br/>row level security| DB[(Supabase<br/>Postgres)]
    API -->|Log with AI / Ask AI| AI[OpenAI]
    Sched[EventBridge hourly schedule] -->|reminder job| API
    API -->|JSON| User
```

| Piece    | Technology                     | Role                                                     |
| -------- | ------------------------------ | -------------------------------------------------------- |
| Frontend | React (TypeScript), Vite, PWA  | UI for logging events and viewing reports, works offline |
| Backend  | Node.js + Express (TypeScript) | REST API, validation, AI features                        |
| Auth     | Supabase Auth                  | Email and password sign-in                               |
| Database | Supabase (Postgres)            | Stores events, categories, goals, moods, and AI usage    |
| AI       | OpenAI                         | Log with AI, Ask AI                                      |
| Hosting  | AWS Lambda + CloudFront        | Serves the frontend and runs the backend                 |
| CI/CD    | GitHub Actions                 | Tests on pull requests, deploy to Lambda on push to main |

**Example flow: logging an event**

1. The user fills out a form in the React app. The change is queued in the offline outbox.
2. When online, React sends `POST /api/events` with JSON and the user's access token.
3. Express verifies the token, validates the data, calculates `duration`, and upserts a row into Supabase on `(user_id, client_id)` under row level security.
4. Express returns the saved event, and React updates the screen and clears the outbox entry.

See `ARCHITECTURE.md` for the full routes, offline layer, and AI details.

## What did I learn?

- How to handle data with an offline app and multiple devices. It requires idempotency to make sure that writes can be tried multiple times without corrupting data.
- Handling user data and integrating AI tools can be tricky. Security is important. My app runs an AI's query as a secure role that can only read temp copies of one user's data with a timeout and row cap.
- I learned how AI can be helpful or not helpful in the dev process. Sometimes it needs direct and close supervision, and things like architecture should be mostly decided by the dev. However there is plenty of help the AI can give. I used it for implementing tests, and streamlining the dev workflow. One thing that was helpful was having it use playwright to test the app and take screenshots which I used in the new user onboarding.

## Does the project integrate with AI?

Yes.

- **Log with AI (`POST /api/ai/parse`).** I type or paste what I did. The server sends it to OpenAI (default `gpt-4o-mini`) along with my categories and recent event names, using structured outputs so the reply is validated JSON. The proposals appear in an edit-before-save screen and only approved ones are saved (`source = 'ai'`).
- **Ask AI (`POST /api/ai/ask`).** The model can call a `run_sql` tool with one SELECT, for up to 6 steps. The server calls the `ai_prepare` database function, which copies only the caller's own events and categories into temporary tables, then runs the query as a read-only role against those copies, with a 5 second timeout and a 200 row cap. The answer comes back along with the SQL that produced it.
- **Limits.** Each person gets a daily AI request limit (default 50), tracked in the `ai_usage` table.

## How I used AI to build the project

I used Cursor's AI agents to help me build most of the project. I started out with my ideas for the app and the basic design. I used it as a dev partner to help me think through the features and how to implement them. I also had it periodically review the code in order to find bugs and improve its quality. I gave the agents access to AWS CLI and a Supabase plugin which enabled them to help me set up the project and make changes to the infrastructure as the project progressed.

## Failover, scaling, performance, authentication, and concurrency

### Authentication and authorization

- Supabase Auth with email and password. The browser sends the access token with every `/api` call.
- The server verifies the token's signature locally against Supabase's public keys. An invalid token returns 401. If the token can't be checked (Supabase outage) the server returns 503, so the app doesn't sign people out during an outage.
- Every query runs with a Supabase client that carries the user's token, so row level security enforces ownership. The service key is used only for token verification and the AI query function.
- The app remembers the signed-in user on the device, so it still opens offline after the access token expires.
- Secrets live in server environment variables only, never in the client code.

### Failover and resilience

- **App tier:** AWS Lambda behind CloudFront is managed and spread across availability zones by AWS. There is no server for me to restart.
- **Database:** Supabase manages Postgres.
- **Client-side failover:** the PWA keeps saved data and a queue of changes in IndexedDB. If the network or backend is down, you can still view data and add, edit, and delete events. Sync retries network errors and 5xx responses until they succeed.
- **Deploys:** GitHub Actions runs a health-check smoke test (`GET /api/health`) after deploying.
- **Known gap:** there is a single region (us-west-2) and a single database, so there is no cross-region failover.

### Scaling

- Lambda scales out per concurrent request automatically, and the server is stateless (all state is in Supabase and the client).
- Postgres is the bottleneck for scale. Queries use indexes on `(user_id, start_time)` and the category foreign key, and `GET /events` pages through results because Supabase caps responses at 1000 rows.
- Ask AI uses a pooled connection with a limited role (`connection limit 20`).
- A daily per-user AI limit protects cost and capacity.

### Performance

- Hashed build files under `/assets` are served `immutable` for a year. `index.html` and the service worker are `no-cache`.
- The service worker precaches the app shell, so repeat loads and offline loads are instant.
- TanStack Query keeps a persisted cache so screens render from saved data and refresh in the background.
- Edits apply optimistically from the local outbox.

### Concurrency

- **Duplicate and retried writes:** creates are upserts on `(user_id, client_id)`, so a retry after a lost response can't create duplicates.
- **Multiple tabs and devices:** tabs share changes over a `BroadcastChannel`, and a Web Lock lets only one tab sync at a time. A `rev` counter detects an edit made while a request is in flight.
- **Data integrity:** check constraints keep `duration` and time order correct, and a composite foreign key keeps an event with a category from the same user.
- **AI quota:** `ai_use` increments the daily counter in a single atomic statement, so simultaneous requests can't exceed the limit.
- **Isolation tests:** `npm run e2e:isolation` in `server/` checks that two accounts can't see or change each other's data.

## Tech stack

React 19, TypeScript, Vite, React Router, Tailwind CSS and shadcn/ui, recharts, TanStack Query (persisted in IndexedDB), vite-plugin-pwa (Workbox), Node 22, Express 5, zod, Supabase (Auth and Postgres), OpenAI, AWS Lambda + CloudFront + EventBridge, GitHub Actions.

## Running locally

1. Copy `.env.example` to `.env` and fill in the Supabase and OpenAI values.
2. Run the schema in `db/schema.sql` in the Supabase SQL Editor.
3. `cd server && npm install && npm run dev` (port 3000).
4. `cd client && npm install && npm run dev` (Vite proxies `/api` to the server).
5. Tests: `npm test` in `client/` and `server/`.

## Project log

See [`ProjectLog.md`](ProjectLog.md).

## Original goals

- **Log activities quickly** and **see where my time goes** by category.
- **Spot patterns** in where I spend the most time and where I have free time.
- **Build a habit of reflection** by making the end-of-day check-in easy.
- **Interactive charts** by day, week, and month.
- Stretch goals (all done): describe my day to AI to log it, ask AI about my data, weekly goals per category, and sharing summaries with friends.
