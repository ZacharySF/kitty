/** A thing's days and time as one line of words ("Mon Wed Fri, 12:40 to 1:30"), and what such a line says when it is changed. */
import { addDays, dateAt, daysApart, weekStart } from "./dates.ts";
import { minuteOf, type Span } from "./items.ts";
import { wallAt } from "./quickAdd.ts";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_WORD = /^(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?$/;
const MONTH_WORD = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/;
const at = (names: string[], word: string) => names.findIndex((name) => word.startsWith(name.toLowerCase()));
const weekday = (day: string) => (dateAt(day).getUTCDay() + 6) % 7;

/** The hour a bare one means: 7 to 12 as they stand, 1 to 6 in the afternoon. */
const bare = (hour: number) => (hour > 0 && hour < 7 ? hour + 12 : hour);
/** A minute of the day, with am or pm only where it would be read as another. */
function timeWord(minutes: number): string {
  const hour = Math.floor(minutes / 60) % 24, short = hour % 12 || 12;
  return `${short}:${String(minutes % 60).padStart(2, "0")}${bare(short) === hour ? "" : hour < 12 ? " am" : " pm"}`;
}
/** The weekdays a weekly rule names, 0 on Monday; null for any other rule. */
function daysIn(rrule: string, day: string): number[] | null {
  if (!/^FREQ=WEEKLY(;|$)/.test(rrule)) return null;
  const named = /(?:^|;)BYDAY=([^;]+)/.exec(rrule)?.[1].split(",").map((one) => BYDAY.indexOf(one)).filter((n) => n >= 0).sort((a, b) => a - b);
  return named?.length ? named : [weekday(day)];
}

/** `span` in words; of what repeats, the days it stands on. */
export function sayWhen({ start, end }: Span, rrule: string, today: string): string {
  if (!start) return "";
  const day = start.slice(0, 10), timed = start.length > 10;
  const date = (iso: string) => `${DAYS[weekday(iso)]} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}${iso.slice(0, 4) === today.slice(0, 4) ? "" : ` ${iso.slice(0, 4)}`}`;
  const weekly = daysIn(rrule, day), days = weekly ? weekly.map((n) => DAYS[n]).join(" ") : /^FREQ=DAILY(;|$)/.test(rrule) ? "Every day" : date(day);
  if (!timed) {
    const last = end ? addDays(end, -1) : day;
    return last > day ? `${date(day)} to ${date(last)}` : days;
  }
  const from = timeWord(minuteOf(start));
  if (!end) return `${days}, ${from}`;
  const to = timeWord(minuteOf(end));
  // A night belongs to the day it begins on.
  return Date.parse(`${end}Z`) - Date.parse(`${start}Z`) <= 86_400_000 ? `${days}, ${from} to ${to}` : `${date(day)} ${from} to ${date(end.slice(0, 10))} ${to}`;
}

/** What a changed line makes of a thing: where it goes, its rule, and the weekdays when those are new. */
export type When = Span & { rrule: string; days: number[] | null };
/**
 * Reads `text` as the days and the time of what stood at `was`. What it leaves out stays: a time alone keeps the day, a
 * beginning alone the length; days alone last all day. `once`: it is about this one of a repeating thing. Null as soon
 * as one word is not understood.
 */
export function readWhen(text: string, was: Span, rrule: string, once = false): When | null {
  const words = text.toLowerCase().replace(/[-–—]/g, " to ").replace(/(\d)\s*([ap]m)\b/g, "$1$2").split(/[\s,]+/).filter(Boolean);
  if (!words.length) return null;
  const now = was.start.slice(0, 10), dates: string[] = [], week: number[] = [], times: { minute: number; said: boolean }[] = [];
  let every = false, whole = false, open = false;
  for (let n = 0; n < words.length; n += 1) {
    const word = words[n], next = words[n + 1], time = /^(\d{1,2})(?::([0-5]\d))?([ap]m)?$/.exec(word);
    if (word === "to" || word === "until") {
      if (open || (!dates.length && !week.length && !times.length)) return null;
      open = true;
      continue;
    }
    if (["and", "at", "on", "from"].includes(word)) continue;
    if (word === "daily" || (word === "every" && next === "day")) { every = true; if (word === "every") n += 1; }
    else if (word === "every") continue;
    else if (word === "all" && next === "day") { whole = true; n += 1; }
    else if (DAY_WORD.test(word)) {
      const day = at(DAYS, word);
      // A date's own weekday says nothing new: "Wed Jan 27".
      if (next && MONTH_WORD.test(next)) continue;
      if (open && !times.length) for (let one = (week.at(-1)! + 1) % 7; one !== day; one = (one + 1) % 7) week.push(one);
      if (dates.length) return null;
      week.push(day);
    } else if (MONTH_WORD.test(word) && /^\d{1,2}$/.test(next ?? "")) {
      n += 1;
      const said = /^20\d\d$/.test(words[n + 1] ?? "") ? words[(n += 1)] : null;
      const iso = (year: number | string) => `${year}-${String(at(MONTHS, word) + 1).padStart(2, "0")}-${next!.padStart(2, "0")}`;
      const years = said ? [said] : [-1, 0, 1].map((by) => Number(now.slice(0, 4)) + by);
      const real = years.map(iso).filter((day) => { const date = new Date(`${day}T12:00:00Z`); return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day); });
      // Without a year, the one nearest to where it stood.
      const day = real.sort((a, b) => Math.abs(daysApart(now, a)) - Math.abs(daysApart(now, b)))[0];
      if (!day) return null;
      dates.push(day);
    } else if (open && dates.length === 1 && !times.length && /^\d{1,2}$/.test(word)) {
      // "Mar 15 to 19": a day of the same month.
      const day = `${dates[0].slice(0, 8)}${word.padStart(2, "0")}`;
      if (day <= dates[0] || Number.isNaN(Date.parse(`${day}T12:00:00Z`))) return null;
      dates.push(day);
    } else if (time) {
      const hour = Number(time[1]);
      if (hour > 23 || (time[3] && (hour < 1 || hour > 12))) return null;
      times.push({ minute: (time[3] ? (hour % 12) + (time[3] === "pm" ? 12 : 0) : bare(hour)) * 60 + Number(time[2] ?? 0), said: !!time[3] });
    } else return null;
    open = false;
  }
  if (open || dates.length > 2 || times.length > 2 || (dates.length && week.length) || (every && (dates.length || week.length)) || (whole && times.length)) return null;
  const task = was.end === null;
  if (task && (dates.length > 1 || times.length > 1 || every || new Set(week).size > 1)) return null;

  // The days.
  const set = [...new Set(week)].sort((a, b) => a - b), had = daysIn(rrule, now), same = !!had && set.join() === had.join();
  let rule = rrule, days: number[] | null = null, day = dates[0] ?? now;
  if (every && !/^FREQ=DAILY(;|$)/.test(rrule)) rule = "FREQ=DAILY";
  if (set.length === 1 && (once || !had)) day = addDays(weekStart(now), set[0]);
  else if (set.length && !same) {
    days = set;
    rule = had ? [...rrule.split(";").filter((part) => !part.startsWith("BYDAY=")), ""].join(";").replace("FREQ=WEEKLY;", `FREQ=WEEKLY;BYDAY=${set.map((n) => BYDAY[n]).join()};`).slice(0, -1)
      : `FREQ=WEEKLY;BYDAY=${set.map((n) => BYDAY[n]).join()}`;
    while (!set.includes(weekday(day))) day = addDays(day, 1);
  }

  // The hours.
  if (!times.length) {
    const last = dates[1] ?? day;
    return last < day ? null : { start: day, end: task ? null : addDays(last, 1), rrule: rule, days };
  }
  const [from, to] = times, start = wallAt(day, from.minute);
  if (task) return { start, end: null, rrule: rule, days };
  let end: string;
  if (!to) {
    const length = was.start.length > 10 ? (Date.parse(`${was.end}Z`) - Date.parse(`${was.start}Z`)) / 60_000 : 60;
    end = wallAt(day, from.minute + length);
  } else {
    let minute = to.minute;
    if (!dates[1] && minute <= from.minute) {
      // "8 pm to 9" is an hour, "10 pm to 2 am" a night.
      if (!to.said && minute + 720 > from.minute && minute + 720 < 1440) minute += 720;
      else if (to.said || minute === 0) minute += 1440;
      else return null;
    }
    end = wallAt(dates[1] ?? day, minute);
    if (end <= start) return null;
  }
  return { start, end, rrule: rule, days };
}

/** Where a series begins when one of it, that stood at `was`, was given `when`: as far away, or on the first of its new days. */
export function seriesSpan(first: Span, was: Span, when: Span & { days: number[] | null }): Span {
  let day = first.start.slice(0, 10);
  if (when.days) while (!when.days.includes(weekday(day))) day = addDays(day, 1);
  else day = addDays(day, daysApart(was.start.slice(0, 10), when.start.slice(0, 10)));
  const shifted = (value: string) => `${addDays(day, daysApart(when.start.slice(0, 10), value.slice(0, 10)))}${value.slice(10)}`;
  return { start: shifted(when.start), end: when.end && shifted(when.end) };
}
