/**
 * Which of his classes is on, by his own calendar, and whether its page may come by itself now. Pure: the clock is given.
 * A class is an event that repeats and has a class, or is called by a course code ("MATH 152", "MATH 152 lab").
 */
import { itemPaint, type Subject } from "../calendar/palette.ts";
import type { Cal, CalendarEvent } from "../calendar/types.ts";

/** What `/calendar` answers with, as far as classes go. */
export type Data = { events: CalendarEvent[]; calendars: Pick<Cal, "id" | "subject_id" | "color">[]; subjects: Subject[] };
export type Meeting = {
  /** The same for the same meeting, whatever else is changed on it. */
  key: string;
  /** Instants. */
  start: string;
  end: string;
  /** The course it is of, as it is said: its class's name, or its code. */
  course: string;
  /** Null: no class has this name yet. */
  subject: number | null;
  /** What hangs on this meeting, not what hangs on all of them. */
  attachments: CalendarEvent["attachments"];
};

const MINUTE = 60_000;
/** So long before it begins the page is there. */
const AHEAD = 5 * MINUTE;
const CODE = /^(?!(?:room|rm|bldg|suite|bus|gate|route|page|day|week)\b)([a-z]{2,5})[ -]?(\d{3})(?:-\d{3})?(?: (?:lab|laboratory|recitation|lecture|class|discussion|seminar))?$/i;
const EXAM = /\b(?:exams?|tests?|midterms?|finals?(?! (?:project|paper|report|presentation|draft)))\b/i;
const APART = /\boffice hours?\b|\bhomework\b|\bdue\b/i;
const CANCELLED = /\bcancell?ed\b|\bno (?:class|lab|lecture|recitation|meeting)\b/i;
const OFF = /\b(?:holiday|vacation|recess|no class(?:es)?|days? off|reading days?|(?:spring|fall|winter|summer|christmas|thanksgiving|semester) break)\b/i;

/** "MATH 152" of "MATH 152 lab"; null for what is not called by a course code. */
export function codeOf(title: string): string | null {
  const found = CODE.exec(title.trim());
  return found && `${found[1].toUpperCase()} ${found[2]}`;
}
/** The class of an event: its own or its calendar's, or the one that has the name of its course. */
function subjectOf(event: CalendarEvent, { calendars, subjects }: Data): Subject | null {
  const code = codeOf(event.title);
  return itemPaint(event, calendars, subjects).subject ?? (code ? subjects.find((one) => codeOf(one.name) === code) : null) ?? null;
}
export function meetingOf(event: CalendarEvent, data: Data): Meeting {
  const subject = subjectOf(event, data);
  return { key: `${event.id} ${event.start}`, start: event.start, end: event.end, course: subject?.name ?? codeOf(event.title) ?? event.title, subject: subject?.id ?? null, attachments: event.is_exception || !event.rrule ? event.attachments : [] };
}
/** Whether it is a meeting of a class, going by itself. */
export const isClass = (event: CalendarEvent, data: Data) => !event.all_day && !!event.rrule && !EXAM.test(event.title) && !APART.test(event.title) && !CANCELLED.test(event.title) && (!!subjectOf(event, data) || !!codeOf(event.title));

const dayOf = (at: string | number) => { const day = new Date(at); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`; };
/** An exam in its place, or a day without classes. */
function callsOff(other: CalendarEvent, event: CalendarEvent, data: Data): boolean {
  if (other === event) return false;
  const day = dayOf(event.start), there = other.all_day ? other.start <= day && other.end > day : Date.parse(other.start) < Date.parse(event.end) && Date.parse(other.end) > Date.parse(event.start);
  if (!there) return false;
  if (!EXAM.test(other.title)) return other.event_type === "outOfOffice" || (other.all_day && OFF.test(other.title));
  if (!other.all_day) return true;
  const own = subjectOf(event, data), code = codeOf(event.title) ?? codeOf(own?.name ?? "");
  return (!!own && subjectOf(other, data)?.id === own.id) || (!!code && other.title.replace(/[ -]/g, "").toUpperCase().includes(code.replace(" ", "")));
}
/** The class that is on at `now`, or about to begin. One that still goes on has its time to its end. */
export function meetingAt(data: Data, now: number): Meeting | null {
  const on = data.events.filter((event) => isClass(event, data) && Date.parse(event.start) - AHEAD <= now && now < Date.parse(event.end) && !data.events.some((other) => callsOff(other, event, data)));
  const running = on.filter((event) => Date.parse(event.start) <= now), all = running.length ? running : on;
  return all.length ? meetingOf(all.reduce((a, b) => (Date.parse(b.start) > Date.parse(a.start) ? b : a)), data) : null;
}
const sameCourse = (a: Meeting, b: Meeting) => (a.subject !== null || b.subject !== null ? a.subject === b.subject : a.course === b.course);
/** The course's last meeting before this one, lecture or lab. */
export function before(meeting: Meeting, data: Data): Meeting | null {
  const start = Date.parse(meeting.start), all = data.events.filter((event) => isClass(event, data) && Date.parse(event.end) <= start).map((event) => meetingOf(event, data)).filter((one) => sameCourse(one, meeting));
  return all.length ? all.reduce((a, b) => (Date.parse(b.start) > Date.parse(a.start) ? b : a)) : null;
}

/** "Jan 28" */
export const shortDay = (at: string | number) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
/** "Thu Jan 28" */
export const longDay = (at: string | number) => `${new Date(at).toLocaleDateString("en-US", { weekday: "short" })} ${shortDay(at)}`;
/** What its page is called. */
export const titleOf = (meeting: Meeting) => `${meeting.course}, ${shortDay(meeting.start)}`;

/** The page that was made for this meeting; `meeting` of a page is when that began, which a small change of the hour does not lose. */
export function pageOf<P extends { meeting: string | null; subject_id: number | null }>({ subject, start, end }: Meeting, pages: readonly P[]): P | undefined {
  return subject === null ? undefined : pages.find((page) => page.meeting !== null && page.subject_id === subject && Date.parse(page.meeting) >= Date.parse(start) - AHEAD && Date.parse(page.meeting) < Date.parse(end));
}

/** What he is at: whether he comes to the window just now, and when he last touched anything, wrote with the pen and typed, in ms. */
export type Sign = { now: number; just: boolean; touched: number; wrote: number; typed: number;
  /** Something is going on that must not be taken from him: he records, has something picked or open, or it is not saved. */
  busy: boolean;
  /** rika! is in front of him. */
  here: boolean };
/** Whether the page may come: he comes to the window just now, or did nothing in it for a minute. */
export const mayCome = ({ now, just, touched, wrote, typed, busy, here }: Sign) =>
  here && !busy && now - wrote >= 2 * MINUTE && now - typed >= MINUTE && (just || now - touched >= MINUTE);
