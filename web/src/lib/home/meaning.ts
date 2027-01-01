/** What Enter does with the words in Home's line, decided and said before it is pressed. Pure: the clock is given. */
import { addDays, dateAt, daysApart } from "../calendar/dates.ts";
import { readLine } from "../calendar/line.ts";
import type { QuickPlan } from "../calendar/quickAdd.ts";
import { parseQuickEvent } from "../calendar/quickParse.ts";
import { timeWord } from "./things.ts";

export type Meaning =
  /** Into the calendar: an event, or a to-do when it has no time. Words that name no day are for today. */
  | { does: "add"; plan: QuickPlan; event: boolean }
  /** To Rika. */
  | { does: "ask" }
  /** The first thing found opens. */
  | { does: "open" }
  /** A focus begins, on a class when the words name one of his; `typed`, its length was in them. */
  | { does: "focus"; minutes: number; typed: boolean; subject: number | null }
  /** The theme of that name is put on. */
  | { does: "wear"; look: string }
  | { does: "note" };

/** Only a question or Rika's name begins like this, whatever day is in it: "what did we do in math on tuesday". */
const ASKS = /^(?:what|whens?|wehn|where|who|why|how|which|is|are|does|did|can|could|should|would|rika|tell me|show me|plan my)(?![\w-])/i;
/** So may something to do: "do laundry tue 9am" is an entry, "do I have class" a question. "find the page with" something is asked; "find physics" only names it. */
const MAY_ASK = /^(?:do|will|explain|summarize|draft|find (?:the|my|me))(?![\w-])/i;
/** A time said as one: "read ch 3-4" has none. */
const CLOCK = /\d\s*[ap]m\b|\d:\d\d|\bat\s+\d/i;

/** Surely a question: nothing needs to be looked for. */
export const asks = (text: string): boolean => /\?\s*$/.test(text) || ASKS.test(text.trim());

/** `name` starts with `text`, or every typed word starts a word of it: "phys test 1" is "PHYS 206 Test 1". */
export function fits(name: string, text: string): boolean {
  const low = name.toLowerCase(), said = text.trim().toLowerCase();
  if (!said) return false;
  if (low.startsWith(said)) return true;
  const words = low.split(/[^\p{L}\p{N}]+/u);
  return said.split(/\s+/).every((typed) => words.some((word) => word.startsWith(typed)));
}

/** The entry in `text`, when a day or a time is in it and words are left. A time alone is its next one. */
export function entryIn(text: string, now: string): Extract<Meaning, { does: "add" }> | null {
  const today = now.slice(0, 10), tomorrow = addDays(today, 1), { title, date, start } = parseQuickEvent(text, today, tomorrow);
  if (!title || (date === null && (start === null || !CLOCK.test(text)))) return null;
  const over = date === null && start! <= Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16));
  const said = readLine(text, today, { start: over ? tomorrow : today }, tomorrow);
  return said?.does === "add" ? said : null;
}

/** A length of a focus in these words, in minutes: "50 min", "1.5 h", and "50" where a number can be nothing else. */
function lengthIn(words: string[], bare: boolean): number | null {
  const [, count, unit] = /^(\d+(?:\.\d+)?) ?(m|mins?|minutes?|h|hrs?|hours?)?$/.exec(words.join(" ")) ?? [];
  const minutes = count && (unit || bare) ? Math.round(Number(count) * (unit?.startsWith("h") ? 60 : 1)) : 0;
  return minutes >= 1 && minutes <= 240 ? minutes : null;
}
const wordsOf = (text: string) => text.toLowerCase().replace(/([a-z])(?=\d{3})/g, "$1 ").split(/[^\p{L}\p{N}.]+/u).filter(Boolean);
/** The focus in `text`, which begins with "focus" or "study" and has a length, a class or both after it, or is only a length. `minutes` is the length it has otherwise. */
export function focusIn(text: string, minutes: number, classes: readonly { id: number; name: string }[]): Extract<Meaning, { does: "focus" }> | null {
  const [first, ...rest] = wordsOf(text), begins = first === "focus" || first === "study";
  if (/[?\n]/.test(text.trim())) return null;
  const words = begins ? rest.filter((word) => word !== "for" && word !== "on") : wordsOf(text);
  const focus = (length: number | null, subject: number | null = null) => ({ does: "focus" as const, minutes: length ?? minutes, typed: length !== null, subject });
  const alone = lengthIn(words, begins);
  if (alone !== null) return focus(alone);
  if (!begins) return null;
  if (!words.length) return focus(null);
  /** The class these words are, its id where he has it: words of its name, or a course's own "math 152", which "page 120" is not. */
  const classIn = (said: string[]): { id: number | null } | null => {
    if (!said.some((word) => /\p{L}/u.test(word))) return null;
    const his = classes.filter((one) => { const name = wordsOf(one.name); return said.every((word) => name.includes(word)); });
    return his.length || /^(?!(?:room|pages?|pgs?|pp|ch) )[a-z]{2,5} \d{3}[a-z]?$/.test(said.join(" ")) ? { id: his.length === 1 ? his[0].id : null } : null;
  };
  // The whole of it first: the number of a course is no length.
  for (const [said, length] of [[words, []], [words.slice(0, -2), words.slice(-2)], [words.slice(0, -1), words.slice(-1)], [words.slice(2), words.slice(0, 2)], [words.slice(1), words.slice(0, 1)]]) {
    const on = classIn(said), long = lengthIn(length, true);
    if (on && (long !== null || !length.length)) return focus(long, on.id);
  }
  return null;
}

/**
 * What `text` may mean, first what Enter does with it; Tab goes on to the next. `first` is the name of the first thing the
 * search found, `now` the wall time "YYYY-MM-DDTHH:MM", `focus` the focus in it (`focusIn`),
 * `look` the theme it is the name of.
 */
export function meanings(text: string, first: string | undefined, now: string, focus: Extract<Meaning, { does: "focus" }> | null = null, look: string | null = null): Meaning[] {
  if (!text.trim()) return [];
  const add = entryIn(text, now), open = first !== undefined && fits(first, text);
  const words = text.trim(), today = now.slice(0, 10);
  // Several lines are no name of something to do.
  const plain: Meaning | null = add || words.includes("\n") ? null
    : { does: "add", event: false, plan: { title: words, day: today, start: null, end: null, whole: false, endDay: addDays(today, 1), where: "", rrule: "", repeat: "" } };
  const entry = add ?? plain;
  const all: Meaning[] = [...(entry ? [entry] : []), { does: "ask" }, ...(open ? [{ does: "open" } as const] : []), { does: "note" }];
  const does = asks(text) ? "ask" : add ? "add" : MAY_ASK.test(words) ? "ask" : open ? "open" : plain ? "add" : "note";
  return [...(focus ? [focus] : []), ...(look ? [{ does: "wear", look } as const] : []), ...all.filter((one) => one.does === does), ...all.filter((one) => one.does !== does)];
}

const inWords = (day: string, options: Intl.DateTimeFormatOptions) => dateAt(day).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
/** The grey word after the caret: "Today", "Note", "Ask", "Tue 9 am", "25 min"; nothing when the first thing found opens. */
export function meaningWord(meaning: Meaning, now: string): string {
  if (meaning.does === "focus") return `${meaning.minutes} min`;
  if (meaning.does !== "add") return { ask: "Ask", note: "Note", open: "", wear: "" }[meaning.does];
  const { day, start } = meaning.plan, near = daysApart(now.slice(0, 10), day) < 7, time = start === null ? "" : timeWord(start);
  if (day === now.slice(0, 10) && start === null) return "Today";
  return near ? [inWords(day, { weekday: "short" }), time].filter(Boolean).join(" ") : [inWords(day, { month: "short", day: "numeric" }), time].filter(Boolean).join(", ");
}

/** A day of something found, as it is said beside its name: "February 15, in 21 days". */
export function dayWords(day: string, today: string): string {
  const left = daysApart(today, day);
  if (left < 0) return inWords(day, { month: "long", day: "numeric", ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) });
  return `${inWords(day, { month: "long", day: "numeric" })}, ${left === 0 ? "today" : left === 1 ? "tomorrow" : `in ${left} days`}`;
}
