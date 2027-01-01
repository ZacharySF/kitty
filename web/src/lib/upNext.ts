import type { MathLaunch } from "./math/launch";
import type { View } from "./workspace";

/**
 * What comes next, soonest and most pressing first: events, dated tasks, job-search reminders, cards due and Math's
 * nudge, read from what each module already serves. Pure, so Node tests can run it; upNext.svelte.ts loads it for
 * the sidebar's Next block and home.
 */
export type CalendarEvent = { id: string; occurrence?: string; title: string; start: string; end?: string | null; all_day: boolean; calendar_id: string; source_key?: string | null; rrule?: string };
export type Task = { id: string; title: string; due: string; status: string; revision: number; completed_at?: string | null; repeat_frequency?: string };
export type Reminder = { id: number; kind: string; due_at: string; label: string; job_id?: number | null };
export type Sources = {
  calendar?: { events: CalendarEvent[]; tasks: Task[] } | null;
  cards?: { due: number } | null;
  reminders?: { due: Reminder[]; upcoming: Reminder[] } | null;
  math?: { kind: "lesson" | "review" | null; title?: string } | null;
};
export type Row = {
  key: string;
  title: string;
  icon: string;
  at: number;
  allDay: boolean;
  overdue: boolean;
  /** The page it opens. */
  view: View;
  /** Cards due, for the row that counts them. */
  count?: number;
  /** Math's lesson or practice, waiting for its page. */
  launch?: MathLaunch;
  /** An event that stands there once: an exam, an appointment, no class. */
  once?: boolean;
  task?: Task;
  reminder?: Reminder;
};

const MINUTE = 60_000;
const DAY = 86_400_000;
/** How close an event must be to come before what is due today. */
const SOON = 60 * MINUTE;
/** An overdue thing older than this stops leading: it is still listed, after what today holds. */
const STALE = 7 * DAY;

export function midnight(at: number): number {
  return new Date(at).setHours(0, 0, 0, 0);
}
/** "YYYY-MM-DD" is a local all-day date; anything else is an instant. */
export function instant(value: string): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00`).getTime() : Date.parse(value);
}

export function nextRows({ calendar, cards, reminders, math }: Sources, now: number): Row[] {
  const today = midnight(now);
  const rows: { rank: number; row: Row }[] = [];
  /** A task or reminder: today's (and the last week's) lead, older ones wait behind the reviews, later ones come last. */
  const dueRank = (at: number) => (at >= today + DAY ? 4 : at < now - STALE ? 3 : 1);

  for (const event of calendar?.events ?? []) {
    const at = instant(event.start);
    const end = event.end ? instant(event.end) : at;
    // A reminder read from its own module is not repeated from its calendar copy.
    if (Math.max(at, end) < now && !(event.all_day && at >= today)) continue;
    if (reminders && event.source_key?.startsWith("reminder:")) continue;
    rows.push({ rank: !event.all_day && at - now <= SOON ? 0 : 4,
      row: { key: `event:${event.id}:${event.occurrence ?? event.start}`, title: event.title, icon: "calendar", at, allDay: event.all_day, overdue: false, view: "calendar", once: !event.rrule } });
  }
  for (const task of calendar?.tasks ?? []) {
    if (!task.due || task.status === "done" || task.status === "cancelled") continue;
    const at = instant(task.due);
    const allDay = task.due.length === 10;
    rows.push({ rank: dueRank(at), row: { key: `task:${task.id}`, title: task.title, icon: "check", at, allDay, overdue: at < (allDay ? today : now), view: "calendar", task } });
  }
  for (const reminder of [...(reminders?.due ?? []), ...(reminders?.upcoming ?? [])]) {
    const at = Date.parse(reminder.due_at);
    rows.push({ rank: dueRank(at), row: { key: `reminder:${reminder.id}`, title: reminder.label, icon: "reminders", at, allDay: false, overdue: at < now, view: "pipeline", reminder } });
  }
  if (cards?.due) rows.push({ rank: 2, row: { key: "cards", title: "Flashcards", icon: "flashcards", at: today, allDay: true, overdue: false, view: "flashcards", count: cards.due } });
  if (math?.kind) rows.push({ rank: 2, row: { key: "math", title: math.kind === "lesson" ? "Math lesson" : "Math review", icon: "math", at: today + 1, allDay: true, overdue: false, view: "math", launch: math.kind === "lesson" ? "lesson" : "practice" } });
  return rows.sort((a, b) => a.rank - b.rank || a.row.at - b.row.at).map(({ row }) => row);
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "in 25 min", "19:00", "Tomorrow 09:00", "Sun 09:00", "8 Nov", "Overdue", "12 due". */
export function whenLabel(row: Row, now: number): string {
  if (row.count !== undefined) return `${row.count} due`;
  if (row.overdue) return "Overdue";
  const days = Math.round((midnight(row.at) - midnight(now)) / DAY);
  if (days === 0) {
    if (row.allDay) return "Today";
    const minutes = Math.round((row.at - now) / MINUTE);
    return minutes <= 0 ? "Now" : minutes <= 60 ? `in ${minutes} min` : clock(row.at);
  }
  // Past the week the day alone says enough.
  if (days >= 7) return new Date(row.at).toLocaleDateString([], { day: "numeric", month: "short" });
  const day = days === 1 ? "Tomorrow" : new Date(row.at).toLocaleDateString([], { weekday: "short" });
  return row.allDay ? day : `${day} ${clock(row.at)}`;
}
