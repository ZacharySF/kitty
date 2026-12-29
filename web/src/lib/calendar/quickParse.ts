/** Natural-language event text: "lunch with Mira fri 12:30 at Café Rose". */
import { addDays, weekStart } from "./dates.ts";

export type QuickEvent = {
  /** Text left once recognised pieces are removed, first letter capitalised. */
  title: string;
  /** `YYYY-MM-DD`, or null when no day was given. */
  date: string | null;
  /** Minutes since midnight. */
  start: number | null;
  end: number | null;
  /** Explicit length ("for 90m", "1h"). */
  minutes: number | null;
  /** "all day" was said. */
  whole: boolean;
  where: string;
  rrule: string;
  /** The repeat as said, e.g. "every week". */
  repeat: string;
};

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WEEKDAY_RE = "monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thu|friday|fri|saturday|sat|sunday|sun";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const DAY_RE = `today|tonight|tomorrow|tmr|${WEEKDAY_RE}`;
type Rule = ["day" | "date" | "time" | "hour" | "range" | "dur" | "where" | "repeat" | "whole", RegExp];
const RULES: Rule[] = [
  ["repeat", new RegExp(`\\b(every\\s+(?:day|week|weekday|month|${WEEKDAY_RE})|daily|weekly|monthly)\\b`, "gi")],
  ["whole", /\ball[ -]day\b/gi],
  ["date", new RegExp(`\\b(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:,?\\s+(20\\d{2}))?\\b`, "gi")],
  ["day", new RegExp(`\\b(today|tonight|tomorrow|tmr|(?:next\\s+)?(?:${WEEKDAY_RE}))\\b`, "gi")],
  ["range", /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/gi],
  ["dur", /\b(?:for\s+)?(\d+(?:\.\d+)?)\s*(m|mins?|minutes|h|hrs?|hours?)\b/gi],
  ["time", /\b(?:at\s+)?(?:(\d{1,2})(?::(\d{2}))?\s*(am|pm)|(\d{1,2}):(\d{2}))\b/gi],
  // A bare hour right after a day ("wed 8"), or after "at" where nothing but a day follows ("dinner at 7").
  ["hour", new RegExp(`(?<=\\b(?:${DAY_RE})\\s+)(1[0-2]|[1-9])(?=\\s|$)|\\bat\\s+(1[0-2]|[1-9])(?=\\s*$|\\s+(?:${DAY_RE}|for|every)\\b)`, "gi")],
  ["where", /(?:\bat|@)\s+(\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*)*)/gu],
];

/** Clock minutes; a bare 1–6 without am/pm reads as afternoon. */
function clock(h: string | undefined, m: string | undefined, ampm: string | undefined) {
  let hours = Number(h ?? 9) % 24;
  if (ampm) hours = (hours % 12) + (ampm.toLowerCase() === "pm" ? 12 : 0);
  else if (hours > 0 && hours < 7) hours += 12;
  return hours * 60 + Number(m ?? 0);
}
/** A day of the year `iso` that exists: "feb 31" and "mar 45" are no dates. */
const real = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso); };
const weekday = (word: string) => WEEKDAYS.findIndex((w) => w.startsWith(word.slice(0, 3)));

/** Parses `text` relative to `today` (`YYYY-MM-DD`); a bare weekday is the first one from the day `from` on. */
export function parseQuickEvent(text: string, today: string, from = addDays(today, 1)): QuickEvent {
  const thisYear = Number(today.slice(0, 4));
  /** The day a "mar 8" names: with its year, else the next one. */
  const dated = (m: RegExpExecArray) => {
    const iso = (year: number) => `${year}-${String(MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    return m[3] ? iso(Number(m[3])) : iso(iso(thisYear) < addDays(today, -1) ? thisYear + 1 : thisYear);
  };
  const found: { start: number; end: number; m: RegExpExecArray; rule: Rule[0] }[] = [];
  for (const [rule, re] of RULES) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const end = m.index + m[0].length;
      if (found.some((s) => m!.index < s.end && end > s.start) || (rule === "date" && !real(dated(m)))) continue;
      found.push({ start: m.index, end, m, rule });
    }
  }
  found.sort((a, b) => a.start - b.start);

  /** The first `target` (0 is Monday) from `day` on. */
  const first = (target: number, day: string) => { const found = addDays(weekStart(day), target); return found < day ? addDays(found, 7) : found; };
  const result: QuickEvent = { title: "", date: null, start: null, end: null, minutes: null, whole: false, where: "", rrule: "", repeat: "" };
  for (const { m, rule } of found) {
    if (rule === "repeat") {
      const word = m[1].toLowerCase().replace(/^every\s+/, "");
      result.repeat = `every ${word.replace(/ly$/, "").replace(/^dai$/, "day")}`;
      const day = weekday(word);
      result.rrule = word === "day" || word === "daily" ? "FREQ=DAILY"
        : word === "weekday" ? "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"
        : word === "month" || word === "monthly" ? "FREQ=MONTHLY"
        : day >= 0 ? `FREQ=WEEKLY;BYDAY=${BYDAY[day]}` : "FREQ=WEEKLY";
    } else if (rule === "where") result.where = m[1];
    else if (rule === "whole") result.whole = true;
    else if (rule === "dur") result.minutes = Math.round(Number(m[1]) * (m[2].toLowerCase().startsWith("h") ? 60 : 1));
    else if (rule === "date") result.date = dated(m);
    else if (rule === "day") {
      const word = m[1].toLowerCase();
      if (word === "tomorrow" || word === "tmr") result.date = addDays(today, 1);
      else if (word === "today" || word === "tonight") result.date = today;
      else {
        const next = /^next\s+/, target = weekday(word.replace(next, ""));
        result.date = next.test(word) ? first(target, addDays(today, 8)) : first(target, from);
      }
    } else if (rule === "range") {
      result.start = clock(m[1], m[2], m[3] ?? m[6]);
      result.end = clock(m[4], m[5], m[6]);
    } else if (rule === "time") result.start = clock(m[1] ?? m[4], m[2] ?? m[5], m[3]);
    else if (rule === "hour") result.start = clock(m[1] ?? m[2], undefined, /\btonight\s*$/i.test(text.slice(0, m.index)) ? "pm" : undefined);
  }

  let title = "";
  let cursor = 0;
  for (const span of found) {
    title += text.slice(cursor, span.start) + " ";
    cursor = span.end;
  }
  title = (title + text.slice(cursor)).replace(/\s+/g, " ").replace(/\s(at|on|@)\s*$/i, "").trim();
  result.title = title.charAt(0).toUpperCase() + title.slice(1);
  return result;
}
