/** Where something held by the pointer goes: pure functions of what it was and what lies under the pointer. */
import { addDays, daysApart } from "./dates.ts";
import { minuteOf, type Span } from "./items.ts";
import { wallAt } from "./quickAdd.ts";

/** What lies under a point of the page: a day, and its minute where hours are drawn; `whole` over the row for whole days. */
export type Spot = { day: string; minute: number | null; whole: boolean };
export type Held = {
  mode: "move" | "resize";
  at: Span;
  /** Where it was taken; null for a to-do from the side panel, which lands under the pointer. */
  grab: Spot | null;
};
/** A dragged thing stands on five minutes. */
const STEP = 5;
/** The length an all-day event takes when it gets a time. */
export const EVENT_MINUTES = 60;
const snapped = (minute: number) => Math.round(minute / STEP) * STEP;
const minutesBetween = (from: string, to: string) => (Date.parse(`${to}:00Z`) - Date.parse(`${from}:00Z`)) / 60000;

export function carried({ mode, at, grab }: Held, spot: Spot): Span {
  const whole = at.start.length === 10, day = at.start.slice(0, 10);
  if (mode === "resize") {
    if (whole || spot.minute === null) return at;
    const end = wallAt(spot.day, Math.max(0, Math.min(1440, snapped(spot.minute))));
    const least = wallAt(day, minuteOf(at.start) + 15);
    return { start: at.start, end: end < least ? least : end };
  }
  /** The first day it stands on, as many days on as the pointer went. */
  const first = grab ? addDays(day, daysApart(grab.day, spot.day)) : spot.day;
  // A month's day is a date: what has a time keeps it.
  if (spot.whole || (spot.minute === null && whole)) {
    const last = at.end && (whole || !at.end.endsWith("T00:00") ? at.end.slice(0, 10) : addDays(at.end.slice(0, 10), -1));
    // Exclusive for whole days already; a timed one covers each day it touched.
    return { start: first, end: last && addDays(first, Math.max(1, daysApart(day, last) + (whole ? 0 : 1))) };
  }
  if (spot.minute === null) return { start: `${first}${at.start.slice(10)}`, end: at.end && `${addDays(at.end.slice(0, 10), daysApart(day, first))}${at.end.slice(10)}` };
  const length = at.end === null ? 0 : whole ? EVENT_MINUTES : minutesBetween(at.start, at.end);
  const within = (minute: number) => Math.max(0, Math.min(1440 - Math.max(length % 1440, STEP), minute));
  const start = whole || grab?.minute == null
    ? wallAt(spot.day, within(snapped(spot.minute)))
    : wallAt(first, within(snapped(minuteOf(at.start) + spot.minute - grab.minute)));
  return { start, end: at.end && wallAt(start.slice(0, 10), minuteOf(start) + length) };
}
