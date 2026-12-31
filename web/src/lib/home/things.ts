/** What waits on Home and in which order the line says it. Pure: the clock is given. */
import type { Row } from "../upNext.ts";

/** One thing the line says: its name, a fact behind it, and in one word what Enter does with it. */
export type Thing = { key: string; kind: "due" | "ask" | "letters" | "job"; name: string; fact: string; word: "done" | "open" };
/** One line of news about jobs: the job, whose it is, and where it is or what they said. `job` is the new one it opens. */
export type News = { key: string; title: string; company: string; said: string; job: number | null };
export type Due = Pick<Row, "key" | "title" | "at" | "allDay" | "overdue" | "reminder">;

const DAY = 86_400_000;
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** "late", "14:30" for today, "today", "tomorrow", "Fri", "Jan 21". */
export function dueWord({ at, allDay, overdue }: Pick<Due, "at" | "allDay" | "overdue">, now: number): string {
  if (overdue) return "late";
  const day = new Date(at), left = Math.round((midnight(at) - midnight(now)) / DAY);
  if (left <= 0) return allDay ? "today" : day.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  if (left === 1) return "tomorrow";
  return day.toLocaleDateString("en-US", left < 7 ? { weekday: "short" } : { month: "short", day: "numeric" });
}
/** A reminder of a job comes as "Company - Title" or "Company — Title"; the title says more. */
export function dueName({ title, reminder }: Pick<Due, "title" | "reminder">): string {
  const cut = reminder?.job_id ? title.search(/ [-—] /) : -1;
  return cut < 0 ? title : `${title.slice(cut + 3)}, ${title.slice(0, cut)}`;
}
export const lettersWord = (count: number) => `${count} ${count === 1 ? "letter" : "letters"} to send`;

/** What is late, what Rika needs a yes for, what is due, then jobs. */
export function sayable({ due, asks, letters, news, now }: { due: readonly Due[]; asks: readonly { key: string; name: string }[]; letters: number; news: readonly News[]; now: number }): Thing[] {
  const say = (row: Due): Thing => ({ key: row.key, kind: "due", name: dueName(row), fact: dueWord(row, now), word: "done" });
  return [
    ...due.filter((row) => row.overdue).map(say),
    ...asks.map((one): Thing => ({ key: one.key, kind: "ask", name: one.name, fact: "Rika", word: "open" })),
    ...(letters ? [{ key: "letters", kind: "letters", name: lettersWord(letters), fact: "", word: "open" } as const] : []),
    ...due.filter((row) => !row.overdue).map(say),
    ...news.map((one): Thing => ({ key: one.key, kind: "job", name: one.title, fact: one.job === null ? `${one.company}, ${one.said}` : one.company, word: "open" })),
  ];
}

/** So many times the line says everything by itself. */
export const ROUNDS = 2;
/**
 * What comes after `key`, or with `by` -1 before it. What has gone meanwhile leaves its place (`at`) to the next one.
 */
export function onward(things: readonly Thing[], key: string | null, at: number, by: 1 | -1 | 0): number {
  if (!things.length) return -1;
  const now = things.findIndex((one) => one.key === key), from = now < 0 ? at - (by > 0 ? 1 : 0) : now;
  return (((from + by) % things.length) + things.length) % things.length;
}
