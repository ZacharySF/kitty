/** Times and picks the Today looks share; pure, so tests read them without a page. */

/** One of the day's events as a look draws it: its times as instants and its calendar's colour. */
export type DayEvent = { id: string; title: string; location: string; url: string; allDay: boolean; from: number; to: number; color: string };
/** A day's events split by the time: all-day ones, timed ones over, and timed ones not over yet. */
export type DaySplit = { allDay: DayEvent[]; past: DayEvent[]; upcoming: DayEvent[] };

export const midnight = (at: number) => {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
};
/** "09:30". */
export const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Whole minutes in `ms`, at least one. */
export const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));
/** Compact length: "12m", "1h 30m". */
export function span(ms: number) {
  const total = minutes(ms);
  return total < 60 ? `${total}m` : `${Math.floor(total / 60)}h${total % 60 ? ` ${total % 60}m` : ""}`;
}
/** The days of `day`'s month as a grid from Sunday: blanks (0) before the 1st. */
export function monthCells(day: number) {
  const first = new Date(day);
  first.setDate(1);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return [...Array<number>(first.getDay()).fill(0), ...Array.from({ length: days }, (_, index) => index + 1)];
}

/**
 * At most `count` of the day's events to draw, in the order of the day: all-day ones, then those
 * not over yet; room left over goes to the latest finished ones, drawn before those still to come.
 */
export function pick(day: DaySplit, count: number): DayEvent[] {
  const allDay = day.allDay.slice(0, count);
  const ahead = day.upcoming.slice(0, count - allDay.length);
  const room = count - allDay.length - ahead.length;
  return [...allDay, ...(room > 0 ? day.past.slice(-room) : []), ...ahead];
}
/** Where a now-line goes among `rows`: before the first timed event not started, after the last timed one; -1 with none timed. */
export function lineIndex(rows: DayEvent[], now: number) {
  const index = rows.findIndex((event) => !event.allDay && event.from > now);
  return index >= 0 ? index : rows.some((event) => !event.allDay) ? rows.length : -1;
}
export const isOver = (event: DayEvent, now: number) => !event.allDay && event.to <= now;
export const isLive = (event: DayEvent, now: number) => !event.allDay && event.from <= now && now < event.to;
/** An event's glyph: a tick once it is over, a pin where it has a place. */
export const glyph = (event: DayEvent, now: number) => (isOver(event, now) ? "check" : event.location ? "location" : "today");
/** When an event is, read from now: "All day", "now · 12m left", "in 25m", or its start once over. */
export function when(event: DayEvent, now: number) {
  if (event.allDay) return "All day";
  if (isLive(event, now)) return `now · ${span(event.to - now)} left`;
  return event.from > now ? `in ${span(event.from - now)}` : clock(event.from);
}
/** A map search for an event's place. */
export const directions = (place: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;

const HOUR = 3_600_000;
/**
 * The hours a day bar spans on `today`: 08:00 to 19:00, widened to whole hours around any timed
 * event outside that, and never past the day itself.
 */
export function daySpan(today: number, timed: DayEvent[]) {
  const end = today + 24 * HOUR;
  let from = today + 8 * HOUR;
  let to = today + 19 * HOUR;
  for (const event of timed) {
    from = Math.min(from, today + Math.floor((Math.max(event.from, today) - today) / HOUR) * HOUR);
    to = Math.max(to, today + Math.ceil((Math.min(event.to, end) - today) / HOUR) * HOUR);
  }
  return { from, to };
}
/** Where `at` falls along `range`, 0 to 100. */
export const along = (range: { from: number; to: number }, at: number) => Math.min(100, Math.max(0, ((at - range.from) / (range.to - range.from)) * 100));
