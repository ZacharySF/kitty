/**
 * Pure helpers the clock and week looks share: what the time reads, how long until an event,
 * which of today's events lie on a twelve-hour dial and the weeks of a month. Pure, so Node
 * tests can import it.
 */
import { midnight } from "../../week.ts";

/** A calendar event as `/api/calendar` answers it. */
export type CalendarEvent = { id: string; title: string; start: string; end: string; all_day: boolean; calendar_id: string };

/** The time as the locale writes it, the day period ("AM") apart; `period` is empty on a 24-hour clock. */
export function clockParts(at: Date, locale?: string): { time: string; period: string; hours: string; minutes: string } {
  const parts = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).formatToParts(at);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    time: parts.filter((part) => part.type !== "dayPeriod").map((part) => part.value).join("").trim(),
    period: value("dayPeriod"),
    hours: value("hour"),
    minutes: value("minute"),
  };
}

/** A wait as a short count: "1m" at least, "19m", "3h", "3h 49m". */
export function countdown(ms: number): string {
  const total = Math.max(1, Math.round(ms / 60_000));
  if (total < 60) return `${total}m`;
  return `${Math.floor(total / 60)}h${total % 60 ? ` ${total % 60}m` : ""}`;
}

/** Where an hour stands on a twelve-hour face, in degrees clockwise from 12. */
export const dialAngle = (at: number) => ((((at - midnight(at)) / 3_600_000) % 12) / 12) * 360;

export type DialArc<T> = { event: T; from: number; to: number; a0: number; a1: number };

/**
 * The timed events that fall in the twelve hours from `now`, each clipped to them, soonest
 * first: on a twelve-hour face only those hours have one place each. An all-day event has none.
 */
export function dialArcs<T extends CalendarEvent>(events: readonly T[], now: number): DialArc<T>[] {
  const until = now + 12 * 3_600_000;
  return events
    .filter((event) => !event.all_day)
    .map((event) => ({ event, from: Math.max(Date.parse(event.start), now), to: Math.min(Date.parse(event.end), until) }))
    .filter((arc) => arc.to > arc.from)
    .sort((a, b) => a.from - b.from)
    .map((arc) => ({ ...arc, a0: dialAngle(arc.from), a1: dialAngle(arc.from) + Math.min(359, Math.max(4, ((arc.to - arc.from) / 43_200_000) * 360)) }));
}

/** How near `at` is over the twelve hours before it: 1 when it is now, near 0 twelve hours out. */
export function nearness(at: number, now: number): number {
  return Math.min(1, Math.max(0.04, 1 - (at - now) / 43_200_000));
}

/** The Monday-first weeks of the month that holds `at`: each day its local midnight, null outside the month. */
export function monthWeeks(at: number): (number | null)[][] {
  const day = new Date(at);
  const first = new Date(day.getFullYear(), day.getMonth(), 1);
  const length = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = Array.from({ length: (first.getDay() + 6) % 7 }, () => null);
  for (let date = 1; date <= length; date++) cells.push(new Date(day.getFullYear(), day.getMonth(), date).getTime());
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
}

/** The span to read for a month grid: from the month's first day to the first day of the next. */
export function monthSpan(at: number): { from: number; days: number } {
  const day = new Date(at);
  const from = new Date(day.getFullYear(), day.getMonth(), 1);
  return { from: from.getTime(), days: new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate() };
}
