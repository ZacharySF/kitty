/** What Home lists: what is to be done today and what comes after it. Pure: the clock is given. */
import type { Row } from "../upNext.ts";

/** One line of news about jobs: the job, whose it is, and where it is or what they said. `job` is the new one it opens. */
export type News = { key: string; title: string; company: string; said: string; job: number | null };
export type Due = Pick<Row, "key" | "title" | "at" | "allDay" | "overdue" | "reminder">;

const DAY = 86_400_000;
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** A time as Home says it, in minutes since midnight: "5 pm", "2:30 pm". */
export function timeWord(minutes: number): string {
  const hour = Math.floor(minutes / 60) % 24, rest = minutes % 60;
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, "0")}` : ""} ${hour < 12 ? "am" : "pm"}`;
}
/** "late", "2:30 pm" for today, "today", "tomorrow", "Fri", "Jan 21". */
export function dueWord({ at, allDay, overdue }: Pick<Due, "at" | "allDay" | "overdue">, now: number): string {
  if (overdue) return "late";
  const day = new Date(at), left = Math.round((midnight(at) - midnight(now)) / DAY);
  if (left <= 0) return allDay ? "today" : timeWord(day.getHours() * 60 + day.getMinutes());
  if (left === 1) return "tomorrow";
  return day.toLocaleDateString("en-US", left < 7 ? { weekday: "short" } : { month: "short", day: "numeric" });
}
/** A reminder of a job comes as "Company - Title" or "Company — Title"; the title says more. */
export function dueName({ title, reminder }: Pick<Due, "title" | "reminder">): string {
  const cut = reminder?.job_id ? title.search(/ [-—] /) : -1;
  return cut < 0 ? title : `${title.slice(cut + 3)}, ${title.slice(0, cut)}`;
}
export const lettersWord = (count: number) => `${count} ${count === 1 ? "letter" : "letters"} to send`;

/** The instant `days` days after today began. */
const dayAfter = (now: number, days: number) => { const day = new Date(midnight(now)); return day.setDate(day.getDate() + days); };
/** So many days ahead are read (upNext.svelte.ts). */
const AHEAD = 8;
/**
 * What there is to do today: what is late, then what has a time, then the rest; an event only when it stands there once. And
 * what can be done after today.
 */
export function daysOf<T extends Row>(rows: readonly T[], now: number): { today: T[]; later: T[] } {
  const tomorrow = dayAfter(now, 1), end = dayAfter(now, AHEAD), due = (row: T) => !!(row.task || row.reminder);
  const rank = (row: T) => (row.overdue ? 0 : row.allDay ? 2 : 1);
  return {
    today: rows.filter((row) => row.at < tomorrow && (due(row) || row.once)).sort((a, b) => rank(a) - rank(b) || a.at - b.at),
    later: rows.filter((row) => row.at >= tomorrow && row.at < end && due(row)).sort((a, b) => a.at - b.at),
  };
}
/** Behind a thing in today's list, what the list does not say already: "late", "2:30 pm". */
export const todayWord = (row: Pick<Due, "at" | "allDay" | "overdue">, now: number): string => (row.allDay && !row.overdue ? "" : dueWord(row, now));
/** "2 by Saturday": how many come after today, and the day of the last one. */
export function laterWord(rows: readonly Pick<Due, "at">[], now: number): string {
  const { at } = rows[rows.length - 1], left = Math.round((midnight(at) - midnight(now)) / DAY);
  const day = left === 1 ? "tomorrow" : new Date(at).toLocaleDateString("en-US", left < 7 ? { weekday: "long" } : { month: "short", day: "numeric" });
  return `${rows.length} by ${day}`;
}

/** What can be done with a thing, in one word each; `timed`, a focus can begin on a to-do. */
export type Act = "done" | "focus" | "tomorrow" | "today" | "change" | "open" | "delete";
export function actsOf({ task, reminder }: Pick<Row, "task" | "reminder">, later: boolean, timed = false): Act[] {
  const day = later ? "today" : "tomorrow";
  if (task) return ["done", ...(timed ? (["focus"] as const) : []), day, "change", "delete"];
  return reminder ? ["done", day, "open", "delete"] : ["open"];
}
