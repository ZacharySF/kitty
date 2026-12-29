/** The calendar's views and the words its header shows for the period on screen. */
import { addDays, dateAt, weekStart } from "./dates.ts";

export type CalendarView = "day" | "week" | "month" | "agenda" | "year" | "plan";
/** The header's tabs; each view's key is its first letter. */
export const VIEWS: readonly { id: CalendarView; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "agenda", label: "Agenda" },
  { id: "year", label: "Year" },
  { id: "plan", label: "Plan" },
];

/** The days `view` shows around `anchor`: whole weeks for a month, four to six of them. */
export function viewDays(view: CalendarView, anchor: string): string[] {
  const month = anchor.slice(0, 8);
  const first = view === "month" ? weekStart(`${month}01`) : view === "week" ? weekStart(anchor) : view === "year" ? `${anchor.slice(0, 4)}-01-01` : anchor;
  const span = (from: string, to: string) => Math.round((dateAt(to).getTime() - dateAt(from).getTime()) / 864e5);
  const count = view === "month" ? Math.ceil(span(first, `${addDays(`${month}28`, 4).slice(0, 8)}01`) / 7) * 7
    : view === "week" ? 7
    : view === "agenda" ? 31
    : view === "year" ? span(first, `${Number(anchor.slice(0, 4)) + 1}-01-01`)
    : 1;
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}

/** Whether `day` is on screen; a month's shows no day of the months around it. */
export const onScreen = (view: CalendarView, anchor: string, day: string) =>
  view === "month" ? day.slice(0, 7) === anchor.slice(0, 7) : viewDays(view, anchor).includes(day);

/** The day a weekday said alone counts from: tomorrow while today is on screen, else the first day there. */
export const weekdaysFrom = (view: CalendarView, anchor: string, today: string) =>
  onScreen(view, anchor, today) ? addDays(today, 1) : view === "month" ? `${anchor.slice(0, 8)}01` : viewDays(view, anchor)[0];

/** `anchor` moved one period on (`step` 1) or back (-1). */
export function stepDate(view: CalendarView, anchor: string, step: number): string {
  if (view !== "month" && view !== "year") return addDays(anchor, step * (view === "week" ? 7 : view === "agenda" ? 31 : 1));
  const date = dateAt(anchor);
  if (view === "year") date.setUTCFullYear(date.getUTCFullYear() + step, date.getUTCMonth(), 1);
  else date.setUTCMonth(date.getUTCMonth() + step, 1);
  return date.toISOString().slice(0, 10);
}

/** The period in the header: "December 2026", "Nov – Dec 2026", "Wed, Dec 23"; `short` leaves out what a phone has no room for. */
export function periodLabel(view: CalendarView, anchor: string, days: string[], short = false): string {
  const format = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(dateAt(day));
  const [first, last] = [days[0], days[days.length - 1]];
  const span = (from: Intl.DateTimeFormatOptions, to = from) => `${format(first, from)} – ${format(last, to)}`;
  if (view === "year") return anchor.slice(0, 4);
  if (view === "day" || view === "plan") return format(anchor, { weekday: "short", month: "short", day: "numeric" });
  if (view === "agenda" && !short) return span({ month: "short", day: "numeric" });
  if (view === "month" || first.slice(0, 7) === last.slice(0, 7)) return format(view === "month" ? anchor : first, { month: short ? "short" : "long", year: "numeric" });
  if (short) return span({ month: "short" });
  return span(first.slice(0, 4) === last.slice(0, 4) ? { month: "short" } : { month: "short", year: "numeric" }, { month: "short", year: "numeric" });
}
