/** Date helpers for exam plans and spaced returns. Dates are `YYYY-MM-DD` strings. */
import type { Guide, Item, Workspace } from "./types";

/** Days until the next spaced return for each rung (mirrors `study.RETURN_LADDER`). */
export const RETURN_LADDER = [1, 3, 7, 16, 35];
/** Planned minutes past which a day counts as heavy. */
export const HEAVY_MINUTES = 90;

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

/** What a spaced return is about: the session's gist, its outcome, or its date. */
export const returnTitle = (guide: Guide) =>
  guide.state.responses[4] || guide.state.responses[0] || `Session of ${new Date(guide.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;

/** "45m", "1h", "1h 30m". */
export const hoursMinutes = (minutes: number) =>
  minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}` : `${minutes}m`;
/** "Wed, Dec 2". */
export const shortDay = (date: string) => formatDay(date, { weekday: "short", month: "short", day: "numeric" });
/** "Today", "Tomorrow" or "Wed, Dec 2". */
export function relativeDay(date: string, today: string) {
  const days = daysBetween(today, date);
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : shortDay(date);
}
/** Planned minutes on `date`. */
export const dayLoad = (plans: Item[], date: string) =>
  plans.reduce((sum, block) => sum + (blockDay(block) === date ? blockMinutes(block) : 0), 0);
/** The returns shown on `date`: today also carries every late one, earlier days none. */
export const returnsOn = (returns: Guide[], date: string, today: string) =>
  date < today ? [] : returns.filter((guide) => (date === today ? guide.state.next_review <= date : guide.state.next_review === date));
/** The earliest block not done, from today on. */
export const nextBlock = (plans: Item[], today: string) =>
  plans.filter((block) => !block.done && blockDay(block) >= today).sort((a, b) => a.start!.localeCompare(b.start!))[0];
export const subjectOf = (data: Workspace, id: number | null | undefined) => data.subjects.find((item) => item.id === id);
export const toneOf = (data: Workspace, id: number | null | undefined) => subjectOf(data, id)?.color || "var(--accent)";

/** What a view of the plan asks PlansView to do. */
export type PlanActions = {
  disabled: boolean;
  onedit: (exam: Item) => void;
  /** Starts a session on the block's subject. */
  onstart: (block: Item) => void;
  ontoggle: (block: Item) => void;
  /** Moves a block to `date` at the same local time. */
  onmove: (block: Item, date: string) => void;
  onexport: (block: Item) => void;
  ondelete: (block: Item) => void;
  ongrade: (guide: Guide, result: "recalled" | "shaky") => void;
  onopen: (guide: Guide) => void;
};
