import { Link } from "react-router-dom";
import {
  CalendarRange,
  ListChecks,
  Radar,
  Smile,
  Sparkles,
  Target,
  Users,
} from "lucide-react";

const reports = [
  {
    to: "/reports/weekly",
    title: "Weekly Report",
    description:
      "Your week in review: time by category, top events, goals, and mood, compared with last week.",
    icon: CalendarRange,
  },
  {
    to: "/reports/goals",
    title: "Goals",
    description:
      'Set "at least" or "no more than" targets for a category, and see how you are tracking against them.',
    icon: Target,
  },
  {
    to: "/reports/events",
    title: "Event Summary",
    description:
      "Browse every event name and see time spent, averages, and this week at a glance.",
    icon: ListChecks,
  },
  {
    to: "/reports/balance",
    title: "Balance Radar",
    description:
      "See how your time is spread across categories. A well-rounded person has a well-rounded chart.",
    icon: Radar,
  },
  {
    to: "/reports/mood",
    title: "Mood Calendar",
    description:
      "See how each day felt, month by month, with your average and a count of each mood.",
    icon: Smile,
  },
  {
    to: "/reports/friends",
    title: "Friends",
    description:
      "Share a short weekly summary with friends, and see theirs: time per category and goal results.",
    icon: Users,
  },
  {
    to: "/reports/ask",
    title: "Ask AI",
    description:
      'Ask questions about your time in plain English, like "how much time did I spend studying last month?"',
    icon: Sparkles,
  },
];

export default function Reports() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Reports</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        {reports.map(({ to, title, description, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="rounded-lg border p-4 transition hover:bg-muted"
          >
            <Icon className="mb-2 size-5 text-muted-foreground" />
            <div className="font-medium">{title}</div>
            <p className="text-sm text-muted-foreground">{description}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
