# UI Design

A rough picture of what the React app needs to do and look like. This is a starting point for discussion, not a final design.

## Design principles

- **Fast logging.** Adding an event should take under 10 seconds. If logging is annoying, I'll stop doing it.
- **Mobile friendly.** I'll often log from my phone, so everything must work on a small screen.
- **Simple and calm.** The point is mindfulness, so keep it uncluttered. No guilt-inducing red warnings.
- **Show, don't make me calculate.** Reports should answer "where did my time go?" at a glance.

## Screens

The app has three main screens, reached from a top nav bar (desktop) or a bottom tab bar (mobile).

| Screen | Purpose |
|---|---|
| **Today** (home) | See and add today's events |
| **History** | Browse and edit past events |
| **Reports** | See time by category over a period |

Later (stretch): **Debrief** (AI), **Goals**, **Chat**.

---

### 1. Today (home)

The default screen. It shows what I've logged today and makes it easy to add more.

```
+--------------------------------------------------+
|  Time Tracker        [Today] [History] [Reports] |
+--------------------------------------------------+
|  Mon, Nov 23                      < Today >      |
|                                                  |
|  Total logged: 6h 30m                            |
|  [=====Academic=====][Work===][Fit][Rec]         |
|                                                  |
|  + Add event                                     |
|                                                  |
|  8:00 - 9:30   Study algorithms     Academic     |
|  9:30 - 10:00  Walk to class        Fitness      |
|  10:00 - 12:00 Shift at the library Work         |
|  ...                                             |
+--------------------------------------------------+
```

Elements:
- **Date header** with previous / next day arrows.
- **Daily summary bar:** total time logged and a thin stacked bar colored by category.
- **Add event button**, always visible. On mobile, it can be a floating button.
- **Event list** for the day, in time order. Each row shows time range, description, category (colored label), and duration. Tapping a row opens it for editing.
- **Empty state:** "Nothing logged yet. What have you done today?"

---

### 2. Add / edit event (form)

Opens as a modal or slide-up panel from Today or History.

```
+---------------------------+
|  Add event            [x] |
|                           |
|  What did you do?         |
|  [___________________]    |
|                           |
|  Category                 |
|  (Spiritual) (Academic)   |
|  (Hobbies) (Work) ...     |
|                           |
|  Date    [ Nov 23, 2026 ] |
|  Start   [ 14:00 ]        |
|  End     [ 15:30 ]        |
|  Duration: 1h 30m         |
|                           |
|  [ Cancel ]   [ Save ]    |
+---------------------------+
```

Fields (match the `event` table):
- **Description** (required text).
- **Category** (required). Shown as tappable chips, not a dropdown, so it takes one tap.
- **Date, start time, end time.** Default the date to today and the start time to the end of the last event.
- **Duration** is shown, not typed. It's calculated from start and end.

Helpful details:
- Quick duration buttons (`+15m`, `+30m`, `+1h`) that set the end time.
- Validation messages in plain language, such as "End time must be after start time."
- Edit mode has a **Delete** button with a confirmation.

---

### 3. History

A way to browse and fix past entries.

- A list of events grouped by day, newest first.
- Filters: date range and category.
- Tap an event to edit it.
- Optionally, a calendar view later.

---

### 4. Reports

Answers "where does my time go?"

```
+--------------------------------------------------+
|  Reports      [Day] [Week] [Month]    < Nov 17-23 >|
|                                                  |
|     Pie / donut chart        Category   Hours  % |
|        (by category)         Academic   14h    35|
|                              Work       12h    30|
|                              Fitness     5h    12|
|                              ...                 |
|                                                  |
|  Time per day (stacked bar chart, Mon - Sun)     |
+--------------------------------------------------+
```

Elements:
- **Period selector:** day, week, or month, with previous / next arrows.
- **Donut chart** of time by category, with matching colors.
- **Table** with hours and percentage per category.
- **Stacked bar chart** showing each day of the period broken down by category.
- Totals shown in hours and minutes.

Later: compare with the previous period, a time-of-day heatmap, weekly goals.

---

## Categories

Each category has a fixed color used everywhere (chips, bars, charts) so I learn to recognize them.

| Category | Suggested color |
|---|---|
| Spiritual | purple |
| Academic | blue |
| Hobbies | orange |
| Work | gray |
| Recreation | yellow |
| Fitness | green |

Category management (add, rename, recolor) can be a small settings screen later. The database currently has only `id` and `description`, so colors would live in the frontend for now.

## Common UI states

- **Loading:** skeleton or spinner while data loads.
- **Empty:** friendly message with a clear next action.
- **Error:** "Couldn't reach the server. Try again." with a retry button.
- **Saving:** disable the Save button and show progress so I don't double-submit.

## Time and dates

- Show times in my local time zone.
- Send times to the server as ISO strings with an offset.
- "Today" means my local day, not the UTC day.

## Stretch screens

- **Debrief:** a text box or microphone. I describe my day, AI proposes a list of events, and I review and edit them before saving.
- **Goals:** set weekly targets per category and see actual vs. goal.
- **Chat:** ask questions about my data in plain language.

## Technology ideas

- React with TypeScript, built with Vite.
- Charts: Recharts.
- Styling: Tailwind CSS (mobile-first).
- Routing: React Router for the three main screens.

## Open questions

- Is the logging flow "log after the fact" (enter start and end), or should there also be a live "Start timer / Stop" button?
- Should the Today screen show a timeline (hour-by-hour) or a simple list?
- Is one user enough, or does the app need login?
- Do I want dark mode?
