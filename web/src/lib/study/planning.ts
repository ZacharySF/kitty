/** Dates, names and order for Study's pages. Dates are `YYYY-MM-DD` strings. */
import type { Item, StudyDay, Workspace } from "./types";

const DAY = 86_400_000;
const noon = (date: string) => Date.parse(`${date}T12:00:00Z`);
export const addDays = (date: string, days: number) => new Date(noon(date) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((noon(to) - noon(from)) / DAY);
export const formatDay = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(noon(date)).toLocaleDateString(undefined, { timeZone: "UTC", ...options });

function wallClock(instant: number, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(instant).map((part) => [part.type, part.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
}
/** The local date of an instant in `timeZone`. */
export const localDay = (iso: string, timeZone: string) => new Date(wallClock(Date.parse(iso), timeZone)).toISOString().slice(0, 10);
export const localTime = (iso: string, timeZone: string) => new Date(wallClock(Date.parse(iso), timeZone)).toISOString().slice(11, 16);
/** Moves an instant by whole days, keeping its wall-clock time in `timeZone` across DST changes. */
export function shiftDays(iso: string, timeZone: string, days: number) {
  const before = Date.parse(iso);
  const moved = before + days * DAY;
  const offset = (instant: number) => wallClock(instant, timeZone) - instant;
  return new Date(moved - (offset(moved) - offset(before))).toISOString();
}
/** The instant (ISO, UTC) a wall-clock `date` + `time` ("HH:MM") names in `timeZone`. */
export function zonedInstant(date: string, time: string, timeZone: string) {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const offset = (instant: number) => wallClock(instant, timeZone) - instant;
  const guess = wall - offset(wall);
  return new Date(wall - offset(guess)).toISOString();
}

export const blockMinutes = (block: Item) => Math.round((Date.parse(block.end!) - Date.parse(block.start!)) / 60_000);
export const blockDay = (block: Item) => localDay(block.start!, block.timezone || "UTC");

/** "45m", "1h", "1h 30m". */
export const hoursMinutes = (minutes: number) =>
  minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}` : `${minutes}m`;
/** "Wed, Dec 2". */
export const shortDay = (date: string) => formatDay(date, { weekday: "short", month: "short", day: "numeric" });
/** When something is due in the fewest words: "Today", "Tomorrow", "Yesterday", "Sat" within the week, else "Jan 2". */
export function dueWords(date: string, today: string) {
  const days = daysBetween(today, date);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days > 1 && days < 7 ? formatDay(date, { weekday: "short" }) : formatDay(date, { month: "short", day: "numeric" });
}
/** "Today", "Tomorrow", "in 12 days", "3 days ago". */
export function daysAway(days: number) {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return days > 0 ? `in ${days} days` : days === -1 ? "Yesterday" : `${-days} days ago`;
}
/** A class's code and the rest of its name: "POLS 206 American government" is "POLS 206" and "American government". A name without a code is all code. */
export function classWords(name: string): { code: string; rest: string } {
  const [, code, rest] = name.match(/^([A-Za-z]{2,5}[ -]?\d{2,4}[A-Za-z]?)(?=$|[\s:,–—-])[\s:,–—-]*(.*)$/) ?? [];
  return code ? { code, rest } : { code: name, rest: "" };
}
/** The seven days from Monday `start`, empty ones included, with only one class's study when `subject` is given. */
export function weekDays(days: StudyDay[], start: string, subject = ""): StudyDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index);
    const subjects = (days.find((day) => day.date === date)?.subjects ?? []).filter((part) => !subject || String(part.id) === subject);
    return { date, subjects, seconds: subjects.reduce((sum, part) => sum + part.seconds, 0) };
  });
}
export const subjectOf = (data: Workspace, id: number | null | undefined) => data.subjects.find((item) => item.id === id);

const RANK: Record<string, number> = { high: 0, normal: 1, low: 2 };
/** By priority, then by due date (undated last). */
export const rankedTasks = (tasks: Item[]) =>
  [...tasks].sort((a, b) => (RANK[a.priority || "normal"] ?? 1) - (RANK[b.priority || "normal"] ?? 1)
    || (a.due_date || "9999").localeCompare(b.due_date || "9999"));
