/** What a letter promises in his name, when that is, and what it meets. Pure: the letter's day is given. */
import { addDays } from "../calendar/dates.ts";
import { wallAt } from "../calendar/quickAdd.ts";
import { parseQuickEvent } from "../calendar/quickParse.ts";

/** A piece of a letter, by its characters. */
export type Span = { from: number; to: number };
/** Wall times "YYYY-MM-DDTHH:MM". */
export type Slot = { start: string; end: string };

const DAY = "(?:next\\s+|this\\s+)?(?:today|tonight|tomorrow|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs?|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\\b(?:['’]s)?";
const DATE = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+20\\d\\d)?";
const CLOCK = "(?:\\d{1,2}(?::\\d\\d)?\\s*[ap]\\.?m\\b\\.?|\\d{1,2}:\\d\\d|noon|midnight)";
const LEAD = "(?:from|between|after|before|until|till|by|at|around)";
const PART = "(?:any\\s*time|all day|(?:in the\\s+)?(?:morning|afternoon|evening|night))";
/** An hour needs a word before it or after it to be one. */
const TIME = `(?:${LEAD}\\s+(?:${CLOCK}|\\d{1,2}(?![\\d:.]))|${CLOCK}|${PART})(?:\\s*(?:-|–|to|and|until|till)\\s*(?:${CLOCK}|\\d{1,2}(?![\\d:.])))?`;
const WHEN = `(?:${DAY}|${DATE}|${TIME})`;
const COUNT = "(?:\\d+(?:\\.\\d+)?|an?|half an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)";
const RULES = [
  // Days and times, with what stands between them: "Thursday's lab from 4 to 6".
  `\\b${WHEN}(?:(?:,?\\s+(?:on\\s+)?|\\s+[\\p{L}'’]+\\s+(?=${LEAD}\\s))${WHEN})*`,
  `\\b${COUNT}\\s+(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?)\\b`,
  "[$€£]\\s?\\d[\\d.,]*\\d|[$€£]\\s?\\d|\\b\\d[\\d.,]*\\s?(?:dollars|euros|usd|eur|percent|%)",
  "(?<=^|[.!?\\n]\\s*)(?:yes|yeah|yep|no)(?=[,.!\\n]|\\s+I\\b|$)",
  "\\bconfirmed\\b|\\bcount me in\\b|\\bworks for me\\b",
  // What he says he will or can do, and what he says is attached or done: to the end of it.
  "(?<!\\b(?:if|as|whether|what|when|where|how|that)\\s)\\bI(?:['’]ll| will| won['’]t| can(?:['’]t|not)?| confirm| accept| promise| agree|['’]d (?:love|like|be (?:happy|glad)) to)\\s+[^,.;!?\\n]+",
  "(?:\\bI(?:['’]ve| have)?\\s+(?:already\\s+|just\\s+)?)?\\b(?:attached|enclosed|sent|submitted|signed|paid|finished|completed|booked|registered)\\b(?:\\s+(?!you\\b)[^,.;!?\\n]+)?",
].map((rule) => new RegExp(rule, "giu"));
const PLACE = /\b(?:at|in|on)\s+(?:the\s+)?(?!(?:Mon|Tues?|Wed|Thu|Thurs|Fri|Sat|Sun|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|May|June|July|March|April|August|\w+day|\w+ber|January|February)\b)(\p{Lu}[\p{L}'’-]*(?:\s+(?:\p{Lu}[\p{L}'’-]*|\d+))*)/gu;
/** What he asks the other one is no promise of his. */
const ASKS = /\b(?:could|can|would|will|do|did|have|are) you\b[^.!?\n]*\??/giu;

const meets = (a: Span, b: Span) => a.from < b.to && b.from < a.to;

/** What `text` promises: the pieces of `given`, which a model named, where they stand word for word, and what is plainly one. */
export function promisesIn(text: string, given: readonly string[] | null = null): Span[] {
  const named: Span[] = [], plain: Span[] = [];
  for (const piece of given ?? []) {
    for (let from = text.indexOf(piece); from >= 0; from = text.indexOf(piece, from + 1)) {
      const span = { from, to: from + piece.length };
      if (named.some((one) => meets(one, span))) continue;
      named.push(span);
      break;
    }
  }
  const asked = [...text.matchAll(ASKS)].map((m) => ({ from: m.index, to: m.index + m[0].length }));
  for (const rule of [...RULES, PLACE]) for (const m of text.matchAll(rule)) {
    const span = { from: m.index, to: m.index + m[0].trimEnd().length };
    if (span.to > span.from && ![...named, ...asked].some((one) => meets(one, span))) plain.push(span);
  }
  const all: Span[] = [];
  for (const span of plain.sort((a, b) => a.from - b.from)) {
    const last = all.at(-1);
    // "Yes, I can": one promise.
    if (last && span.from <= last.to + 2 && /^[,\s]*$/.test(text.slice(last.to, span.from))) last.to = Math.max(last.to, span.to);
    else all.push({ ...span });
  }
  return [...named, ...all].sort((a, b) => a.from - b.from);
}

const NUMBERS: Record<string, string> = { a: "1", an: "1", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", twelve: "12" };
/** As the calendar's line reads it (calendar/quickParse.ts). */
function plainly(text: string): string {
  return text.toLowerCase().replace(/’/g, "'").replace(/\b([ap])\.m\b\.?/g, "$1m").replace(/'s\b/g, "").replace(/(\d)(?:st|nd|rd|th)\b/g, "$1")
    .replace(/\bnoon\b/g, "12:00").replace(/\bmidnight\b/g, "0:00").replace(/\bhalf an hour\b/g, "30 minutes")
    .replace(/\b(an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)(?=\s+(?:hours?|minutes?)\b)/g, (word) => NUMBERS[word])
    .replace(new RegExp(`\\b(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\\s+(?=${DATE})`, "g"), "")
    .replace(/(\d|[ap]m)\s*(?:to|until|till)\s*(?=\d)/g, "$1-").replace(/\bbetween\s+(\d[\d:]*(?:\s*[ap]m)?)\s+and\s+(?=\d)/g, "$1-")
    .replace(/\b(after|before|until|till|by|at|around|from)\s+(\d{1,2})(?![\d:-]|\s*[ap]m|\s*-)/g, "$1 $2:00");
}
/** From when to when a part of a day is, in hours. */
const PARTS: [RegExp, number, number][] = [[/\bmorning\b/, 8, 12], [/\bafternoon\b/, 12, 17], [/\b(?:evening|tonight|night)\b/, 17, 22], [/\bany ?time\b|\ball day\b/, 8, 18]];

/**
 * When the promise `text` is, read on `today`, the letter's day. A time without a day is on `day`, the one the letter named
 * before it. A day alone takes no time of his. `day` comes back as the last one named.
 */
export function timesOf(text: string, today: string, day: string | null = null): { slots: Slot[]; day: string | null } {
  const slots: Slot[] = [];
  let open: { start: number; end: number } | null = null;
  const put = (on: string, { start, end }: { start: number; end: number }) => slots.push({ start: wallAt(on, start), end: wallAt(on, end) });
  for (const piece of plainly(text).split(/\s*[,;]\s*|\s+(?:or|and)\s+/)) {
    const said = parseQuickEvent(piece, today);
    if (said.date) day = said.date;
    let time: { start: number; end: number } | null = null;
    const { start } = said;
    if (start !== null) {
      let end = said.end ?? start + (said.minutes ?? 60), from = start;
      // "10 to 1 pm" begins in the morning; "10 pm to 1 am" ends on the next day.
      if (said.end !== null && end <= from) { if (from - 720 >= 0 && from - 720 < end) from -= 720; else end += 1440; }
      if (said.end === null) {
        if (/\bby\s+\d/.test(piece)) continue;
        if (/\bafter\s+\d/.test(piece)) end = Math.max(19 * 60, start + 60);
        else if (/\b(?:before|until|till)\s+\d/.test(piece)) { end = start || 1440; from = Math.min(9 * 60, end - 60); }
      }
      time = { start: from, end };
    } else {
      const part = PARTS.find(([word]) => word.test(piece));
      if (part) time = { start: part[1] * 60, end: part[2] * 60 };
    }
    if (time && day) { put(day, time); open = null; }
    else if (time) open = time;
    else if (said.date && open) { put(said.date, open); open = null; }
  }
  return { slots, day };
}

export const overlap = (a: Slot, b: Slot) => a.start < b.end && b.start < a.end;
/** One promise of one letter. */
export type Promised = Span & { letter: string; slots: Slot[] };

/** All that `letters` promise, in their order. */
export function promisesOf(letters: readonly { id: string; text: string; given: readonly string[] | null; day: string }[]): Promised[] {
  return letters.flatMap(({ id, text, given, day: written }) => {
    let day: string | null = null;
    return promisesIn(text, given).map((span) => {
      const read = timesOf(text.slice(span.from, span.to), written, day);
      day = read.day;
      return { ...span, letter: id, slots: read.slots };
    });
  });
}
/** Promises in two different letters that take the same time. */
export function collisions(all: readonly Promised[]): [Promised, Promised][] {
  return all.flatMap((a, at) => all.slice(at + 1).filter((b) => a.letter !== b.letter && a.slots.some((one) => b.slots.some((two) => overlap(one, two)))).map((b): [Promised, Promised] => [a, b]));
}
/** What the calendar has: its name and its wall times. */
export type Busy = Slot & { title: string };
/** "MATH 152 until 12:20": what stands in the calendar where the promise is. What the letter itself is about is no collision. */
export function standsThere(promise: Promised, busy: readonly Busy[], about: string): string {
  const words = new Set(about.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
  const there = busy.filter((one) => promise.slots.some((slot) => overlap(slot, one) && !(slot.start === one.start && (one.title.toLowerCase().match(/\p{L}{4,}/gu) ?? []).some((word) => words.has(word)))))
    .sort((a, b) => (a.start < b.start ? -1 : 1));
  if (!there.length) return "";
  const [{ title, end }] = there, hour = Number(end.slice(11, 13));
  return `${title} until ${hour % 12 || 12}${end.slice(13, 16)}${there.length > 1 ? `, ${there.length - 1} more` : ""}`;
}
/** The days the calendar is read for; null when nothing has a time. */
export function daysFor(all: readonly Promised[]): { from: string; to: string } | null {
  const slots = all.flatMap((one) => one.slots);
  if (!slots.length) return null;
  const from = slots.map((one) => one.start).sort()[0].slice(0, 10), to = slots.map((one) => one.end).sort().at(-1)!.slice(0, 10), most = addDays(from, 60);
  return { from, to: addDays(to < most ? to : most, 1) };
}
