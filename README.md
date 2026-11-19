# Time Tracker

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
    CATEGORY ||--o{ EVENT : "classifies"

    CATEGORY {
        int id PK
        text description
    }

    EVENT {
        int id PK
        text description
        timestamptz start_time
        timestamptz end_time
        int duration "minutes"
        int category_id FK
    }
```

- Each **Event** belongs to exactly one **Category** (e.g. Spiritual, Academic, Work, Fitness).
- A **Category** can have many Events.
- `duration` is stored in minutes. It can be computed from `end_time - start_time`. Storing it makes reports simpler, but it must be kept in sync with the two timestamps.
- In the `EVENT` table the `category` column is the foreign key `category_id`.

## System Design

```mermaid
flowchart LR
    User([User's browser]) -->|HTTPS| Web[React web app<br/>static hosting on AWS]
    Web -->|REST / JSON| API[TypeScript server<br/>Node.js + Express<br/>hosted on AWS]
    API -->|SQL via supabase-js| DB[(Supabase<br/>Postgres)]
    DB -->|rows| API
    API -->|JSON| Web
```

| Piece    | Technology                     | Role                                      |
| -------- | ------------------------------ | ----------------------------------------- |
| Frontend | React (TypeScript)             | UI for logging events and viewing reports |
| Backend  | Node.js + Express (TypeScript) | REST API, validation, business logic      |
| Database | Supabase (Postgres)            | Stores events and categories              |
| Hosting  | AWS                            | Serves the frontend and runs the backend  |

### Example flow: logging an event

1. The user fills out a form in the React app.
2. React sends `POST /events` with JSON to the Express server.
3. Express validates the data, calculates `duration`, and inserts a row into Supabase.
4. Express returns the saved event, and React updates the screen.

### AWS hosting options

- **Frontend:** AWS Amplify Hosting, or S3 + CloudFront.
- **Backend:** AWS App Runner or Elastic Beanstalk are the simplest for an Express app. Lambda is possible but adds setup.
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
