/** What a line drawn under words puts into the calendar, by the same words as the line at the calendar's foot. */
import { readLine } from "../calendar/line.ts";
import type { QuickPlan } from "../calendar/quickAdd.ts";
import { parseQuickEvent } from "../calendar/quickParse.ts";
import { addDays } from "../calendar/dates.ts";
import type { Stroke } from "./neater.ts";
import { wordsOf } from "./lines.ts";
import { markOf } from "./marks.ts";

export type Entry = { plan: QuickPlan; event: boolean };
/** The entry in `text`, or null where it names no day. */
export function entryIn(text: string, today: string): Entry | null {
  const tomorrow = addDays(today, 1), said = readLine(text, today, { start: today }, tomorrow);
  return said?.does === "add" && parseQuickEvent(text, today, tomorrow).date !== null ? { plan: said.plan, event: said.event } : null;
}
/** The entry in what a line was drawn under: the words over it, or all of the writing where it goes under nearly all of that. */
export function entryOver(under: Pick<Stroke, "l" | "r" | "w">, line: readonly Stroke[], text: string, today: string): Entry | null {
  const room = markOf(line.flatMap((stroke) => stroke.line)), over = Math.min(under.r, room.r) - Math.max(under.l, room.l);
  const words = wordsOf(line, text).filter(({ of }) => { const own = markOf(of.flatMap((stroke) => stroke.line)); return Math.min(under.r, own.r) - Math.max(under.l, own.l) > 0.5 * own.w; });
  return entryIn(words.map(({ word }) => word).join(" "), today) ?? (over > 0.7 * room.w ? entryIn(text, today) : null);
}
