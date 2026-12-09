# Timefulness

A web app for logging daily activities, seeing where my time goes, and reflecting on it.

## Purpose and Goals

### Purpose

It's easy to feel busy without knowing where the time actually went. This project is a web app that lets me log what I do each day, see how much time each activity takes, and look at the results by category. The goal is to be more mindful of my time and to spend it more on purpose.

### Who it's for

Me first. It would also suit anyone who wants a simple, honest picture of their week, such as students balancing school, work, faith, fitness, and rest.

### Goals

- **Log activities quickly.** Record what I did, when it started and ended, and which category it belongs to.
- **See where my time goes.** Show the percentage of time spent in each category (Spiritual, Academic, Hobbies, Work, Recreation, Fitness).
- **Spot patterns.** Find where I spend the most time and where I have free time I could use better.
- **Build a habit of reflection.** Make checking in at the end of the day easy enough that I keep doing it.
- **Interactive Charts** Show charts and graphs that show time spent on individual activities or categories throughout a day, week, or month.

### Stretch goals

- Describe my day by voice or text and have AI turn it into logged events.
- Ask AI questions about my data ("How much did I study this week?").
- Set weekly goals per category and compare them with what I actually did.
- Optional public sharing of category summaries for motivation and accountability.

### Success looks like

I log my time for at least two weeks and the reports show me something about my habits that I didn't already know.

## Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o{ CATEGORY : "owns"
    USERS ||--o{ EVENT : "owns"
    USERS ||--o{ AI_USAGE : "has"
    CATEGORY ||--o{ EVENT : "classifies"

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

    AI_USAGE {
        uuid user_id PK, FK
        date day PK
        int count "AI requests that day"
    }
```

- Every row is owned by a user. Row level security lets a signed-in user read and write only their own rows.
- Each **Event** belongs to exactly one **Category** (e.g. Spiritual, Academic, Work, Fitness). The foreign key is `(user_id, category_id)`, so an event can only use a category owned by the same user.
- A **Category** can have many Events. Its `description` is unique per user, and new accounts are seeded with six default categories.
- `duration` is stored in minutes, and a check constraint keeps it equal to `end_time - start_time` (and `end_time > start_time`).
- `source` records whether the event was typed by hand (`manual`) or approved from an AI suggestion (`ai`).
- `client_id` is chosen by the client, so a retried create (offline sync) can't add a duplicate. It is unique per user.
- `AI_USAGE` holds one row per user per day and enforces the daily AI limit. Only the server touches it.

## System Design

```mermaid
flowchart LR
    User([User's browser<br/>React PWA<br/>service worker + IndexedDB outbox]) -->|HTTPS| CF[CloudFront]
    CF --> API[AWS Lambda<br/>Express + TypeScript<br/>serves /api and the React build]
    User -->|sign in| Auth[Supabase Auth]
    API -->|verify token| Auth
    API -->|queries as the user<br/>row level security| DB[(Supabase<br/>Postgres)]
    API -->|Log with AI / Ask AI| AI[OpenAI]
    API -->|JSON| User
```

| Piece    | Technology                     | Role                                      |
| -------- | ------------------------------ | ----------------------------------------- |
| Frontend | React (TypeScript), PWA        | UI for logging events and viewing reports, works offline |
| Backend  | Node.js + Express (TypeScript) | REST API, validation, AI features         |
| Auth     | Supabase Auth                  | Email and password sign-in                |
| Database | Supabase (Postgres)            | Stores events, categories, and AI usage   |
| AI       | OpenAI                         | Log with AI, Ask AI                       |
| Hosting  | AWS Lambda + CloudFront        | Serves the frontend and runs the backend  |

### Example flow: logging an event

1. The user fills out a form in the React app. The change is queued in the offline outbox.
2. When online, React sends `POST /events` with JSON and the user's access token.
3. Express verifies the token, validates the data, calculates `duration`, and upserts a row into Supabase on `(user_id, client_id)` under row level security.
4. Express returns the saved event, and React updates the screen and clears the outbox entry.

### AWS hosting options

- **Hosting:** one AWS Lambda function (Express via Lambda Web Adapter) serves both `/api` and the built React app behind CloudFront, so the browser sees a single origin.
- See `ARCHITECTURE.md` for details.
- Keep Supabase keys in server environment variables only, never in the React code.

## Daily Goals

Planned pace: about 2 hours per day.

| Date   | Goal                                                                  |
| ------ | --------------------------------------------------------------------- |
| Nov 19 | Finish README, ERD, and system design                                 |
| Nov 20 | Create Supabase project, tables, and seed categories                  |
| Nov 21 | Scaffold Express + TypeScript server, connect to Supabase             |
| Nov 22 | Server endpoints: `GET/POST /events`, `GET /categories`               |
| Nov 23 | Scaffold React app, event entry form                                  |
| Nov 24 | Connect frontend to backend, list events                              |
| Nov 25 | Edit and delete events. Start logging my real days with the app       |
| Nov 26 | Light day (Thanksgiving): buffer / catch up                           |
| Nov 27 | Report: percentage of time per category (chart)                       |
| Nov 28 | Report: day / week / month filters                                    |
| Nov 29 | Deploy to AWS (first attempt)                                         |
| Nov 30 | Fix deployment issues, set AWS billing alarm. Fallback: Vercel/Render |
| Dec 1  | AI: parse a daily debrief (text) into events                          |
| Dec 2  | AI: edit-before-save UI and prompt refinement                         |
| Dec 3  | Stretch (pick one): weekly goals vs. actual, or chat with my data     |
| Dec 4  | Continue stretch feature, or buffer / catch up                        |
| Dec 5  | UI polish, mobile layout, error handling                              |
| Dec 6  | Testing and bug fixes using my real data                              |
| Dec 7  | Buffer (finals week, light day)                                       |
| Dec 8  | Finalize README, screenshots                                          |
| Dec 9  | Presentation prep and final deployment check                          |
| Dec 10 | Final day: submit and present                                         |

The core app (logging, categories, reports, deployment) is finished by Nov 30. After that, only the AI feature and one stretch feature are planned. No new features after Dec 4. Voice input is optional if there is time left.
