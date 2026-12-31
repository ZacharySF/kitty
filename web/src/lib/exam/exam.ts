/** Which event of the calendar is an exam, of which course, and since when his pages belong to it. */
import { itemPaint } from "../calendar/palette.ts";
import type { CalendarEvent } from "../calendar/types.ts";
import { courseIn, isClass, isExam, isQuiz, sameCourse, type Data } from "../classes/course.ts";
import { semesterFrom } from "../notes/semester.ts";

export type Exam = { /** "MATH 152" */ course: string; /** The classes its pages are filed under: the course's and its lab's. */ subjects: number[]; quiz: boolean };
/** The pages of an exam: of these classes, written from one moment to the other, in ms. */
export type Scope = { course: string; subjects: number[]; from: number; to: number };

/** So far back it is looked. */
const YEAR = 400 * 864e5;

/** When an event begins or ends, in ms; a whole day at its midnight here. */
const at = (event: CalendarEvent, end: "start" | "end") => Date.parse(event.all_day ? `${event[end]}T00:00` : event[end]);
const plain = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** The exam an event is; null for everything else, and where none of his classes is of its course. */
export function examOf(event: CalendarEvent, { calendars, subjects }: Data): Exam | null {
  if (!isExam(event.title)) return null;
  const title = plain(event.title), code = courseIn(event.title);
  const own = itemPaint(event, calendars, subjects).subject ?? subjects.find((one) => (code ? courseIn(one.name) === code : one.name.trim().length > 2 && title.includes(plain(one.name))));
  if (!own) return null;
  return { course: courseIn(own.name) ?? own.name, subjects: sameCourse(own, subjects).map(({ id }) => id), quiz: isQuiz(event.title) };
}
/** What has to be known of the calendar to tell where the pages of an exam begin. */
export const reach = (event: CalendarEvent) => ({ start: new Date(at(event, "start") - YEAR).toISOString(), end: new Date(at(event, "end")).toISOString() });
/** The pages of an exam: since the course's last one, else since the semester began. `data`: the calendar of the year before it. */
export function scopeOf(event: CalendarEvent, data: Data): Scope {
  const { course, subjects, quiz } = examOf(event, data)!, begins = at(event, "start"), to = event.all_day ? at(event, "end") : begins;
  let from = semesterFrom(data.events.filter((one) => isClass(one, data)).map((one) => at(one, "start")), begins);
  for (const other of data.events) {
    const end = at(other, "end"), own = end <= begins && end > from ? examOf(other, data) : null;
    if (own?.course === course && (quiz || !own.quiz)) from = end;
  }
  return { course, subjects, from, to };
}
