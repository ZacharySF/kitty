/** Which event of the calendar is an exam, of which course, and since when his pages belong to it. */
import { itemPaint, type Subject } from "../calendar/palette.ts";
import type { Cal, CalendarEvent } from "../calendar/types.ts";

/** What `/calendar` answers with, as far as exams go. */
export type Data = { events: CalendarEvent[]; calendars: Pick<Cal, "id" | "subject_id" | "color">[]; subjects: Subject[] };
export type Exam = { /** "MATH 152" */ course: string; /** The classes its pages are filed under: the course's and its lab's. */ subjects: number[]; quiz: boolean };
/** The pages of an exam: of these classes, written from one moment to the other, in ms. */
export type Scope = { course: string; subjects: number[]; from: number; to: number };

const DAY = 864e5;
const SAYS = /\b(?:exams?|tests?|midterms?|finals?|quiz(?:zes)?)\b/i, QUIZ = /\bquiz(?:zes)?\b/i;
/** What is about an exam, or only called final. */
const ABOUT = /\b(?:reviews?|prep|preparation|practice|study|homework|hw|due|office hours?|sign[- ]?up|registration|results?|grades?|project|paper|report|presentation|draft|essay)\b/i;
const CANCELLED = /\bcancell?ed\b|\bno (?:exam|test|quiz|class|lab|lecture)\b/i;
const CODE = /\b(?!(?:exams?|tests?|quiz|final|room|rm|bldg|suite|bus|gate|route|page|day|week)\b)([a-z]{2,5})[ -]?(\d{3})(?!\d)/i;
/** A break this long is one between two semesters; so far back it is looked, and so far back his pages count without any class. */
const BREAK = 14 * DAY, YEAR = 400 * DAY, HALF = 180 * DAY;

const codeOf = (title: string) => { const found = CODE.exec(title); return found && `${found[1].toUpperCase()} ${found[2]}`; };
/** When an event begins or ends, in ms; a whole day at its midnight here. */
const at = (event: CalendarEvent, end: "start" | "end") => Date.parse(event.all_day ? `${event[end]}T00:00` : event[end]);
const plain = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** The exam an event is; null for everything else, and where none of his classes is of its course. */
export function examOf(event: CalendarEvent, { calendars, subjects }: Data): Exam | null {
  if (!SAYS.test(event.title) || ABOUT.test(event.title) || CANCELLED.test(event.title)) return null;
  const title = plain(event.title), code = codeOf(event.title);
  const own = itemPaint(event, calendars, subjects).subject ?? subjects.find((one) => (code ? codeOf(one.name) === code : one.name.trim().length > 2 && title.includes(plain(one.name))));
  if (!own) return null;
  const course = codeOf(own.name), all = course ? subjects.filter((one) => codeOf(one.name) === course) : [own];
  return { course: course ?? own.name, subjects: all.map(({ id }) => id), quiz: QUIZ.test(event.title) };
}
/** Whether it is a meeting of one of his classes. */
const isClass = (event: CalendarEvent, data: Data) => !event.all_day && !!event.rrule && !SAYS.test(event.title) && !ABOUT.test(event.title) && !CANCELLED.test(event.title) &&
  (!!itemPaint(event, data.calendars, data.subjects).subject || codeOf(event.title) !== null);

/** What has to be known of the calendar to tell where the pages of an exam begin. */
export const reach = (event: CalendarEvent) => ({ start: new Date(at(event, "start") - YEAR).toISOString(), end: new Date(at(event, "end")).toISOString() });
/** The pages of an exam: since the course's last one, else since the semester began. `data`: the calendar of the year before it. */
export function scopeOf(event: CalendarEvent, data: Data): Scope {
  const { course, subjects, quiz } = examOf(event, data)!, begins = at(event, "start"), to = event.all_day ? at(event, "end") : begins;
  let from = to - HALF;
  const classes = data.events.filter((one) => isClass(one, data) && at(one, "start") < begins).map((one) => at(one, "start")).sort((a, b) => b - a);
  if (classes.length) {
    const first = classes.findIndex((start, i) => i + 1 === classes.length || start - classes[i + 1] >= BREAK);
    from = new Date(classes[first]).setHours(0, 0, 0, 0);
  }
  for (const other of data.events) {
    const end = at(other, "end"), own = end <= begins && end > from ? examOf(other, data) : null;
    if (own?.course === course && (quiz || !own.quiz)) from = end;
  }
  return { course, subjects, from, to };
}
