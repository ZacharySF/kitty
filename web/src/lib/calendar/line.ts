/** What the line at the calendar's foot understands: another view, a place in time, or a thing to put in. */
import { planQuick, type QuickPlan, type QuickSlot } from "./quickAdd.ts";
import { parseQuickEvent } from "./quickParse.ts";
import { addDays } from "./dates.ts";
import { VIEWS, type CalendarView } from "./views.ts";

export type Said =
  | { does: "view"; view: CalendarView }
  | { does: "step"; by: 1 | -1 }
  /** A month or today keeps the view; a day opens. */
  | { does: "go"; day: string; to: "month" | "day" | "today" }
  /** With a time, or over several days, it is an event; else a to-do. */
  | { does: "add"; plan: QuickPlan; event: boolean };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * `text` read on `today`; what it leaves out comes from `at`, the day in view or the time pressed on. A bare weekday is
 * the first one from the day `from` on (`weekdaysFrom`).
 */
export function readLine(text: string, today: string, at: QuickSlot, from: string): Said | null {
  const said = text.trim().toLowerCase();
  if (!said) return null;
  const view = VIEWS.find((one) => one.id === said);
  if (view) return { does: "view", view: view.id };
  if (said === "next" || said === "back") return { does: "step", by: said === "next" ? 1 : -1 };
  if (said === "today") return { does: "go", day: today, to: "today" };
  const [, word, year] = /^([a-z]{3,})(?:\s+(\d{4}))?$/.exec(said) ?? [];
  const month = word ? MONTHS.findIndex((name) => name.startsWith(word)) + 1 : 0;
  if (month) {
    const [thisYear, thisMonth] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    return { does: "go", day: `${year ?? thisYear + (month < thisMonth ? 1 : 0)}-${String(month).padStart(2, "0")}-01`, to: "month" };
  }
  const plan = planQuick(text, today, at, from);
  if (!plan.title) {
    const { date, start } = parseQuickEvent(text, today, from);
    return date && start === null ? { does: "go", day: date, to: "day" } : null;
  }
  return { does: "add", plan, event: plan.start !== null || plan.whole || plan.endDay > addDays(plan.day, 1) };
}
