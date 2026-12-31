/**
 * What an event of his calendar is to a course: one of its classes, one of its exams, or neither. A course is called by its
 * code ("MATH 152"), or as its class is.
 */
import { itemPaint, type Subject } from "../calendar/palette.ts";
import type { Cal, CalendarEvent } from "../calendar/types.ts";

/** What `/calendar` answers with, as far as courses go. */
export type Data = { events: CalendarEvent[]; calendars: Pick<Cal, "id" | "subject_id" | "color">[]; subjects: Subject[] };

const EXAM = /\b(?:exams?|tests?|midterms?|finals?|quiz(?:zes)?)\b/i, QUIZ = /\bquiz(?:zes)?\b/i;
/** What is about an exam or a class, or only called final. */
const ABOUT = /\b(?:reviews?|prep|preparation|practice|study|homework|hw|due|office hours?|sign[- ]?up|registration|results?|grades?|project|paper|report|presentation|draft|essay)\b/i;
const CANCELLED = /\bcancell?ed\b|\bno (?:exam|test|quiz|class|lab|lecture|recitation|meeting)\b/i;
const CODE = /\b(?!(?:exams?|tests?|quiz|final|room|rm|bldg|suite|bus|gate|route|page|day|week)\b)([a-z]{2,5})[ -]?(\d{3})(?!\d)/i;
const CLASS = /^[a-z]{2,5}[ -]?\d{3}(?:-\d{3})?(?: (?:lab|laboratory|recitation|lecture|class|discussion|seminar))?$/i;

/** The course a text names: "MATH 152" of "Final: math152-509". */
export function courseIn(text: string): string | null {
  const found = CODE.exec(text);
  return found && `${found[1].toUpperCase()} ${found[2]}`;
}
/** The course whose class is called so: "MATH 152" of "MATH 152 lab"; null for every other title. */
export const codeOf = (title: string) => (CLASS.test(title.trim()) ? courseIn(title) : null);
/** The classes of a course: with a code in its name all that have it, as its lab's. */
export function sameCourse<S extends { name: string }>(own: S, all: readonly S[]): S[] {
  const code = courseIn(own.name);
  return code ? all.filter((one) => courseIn(one.name) === code) : [own];
}
/** The class an event is filed under: its own or its calendar's, or the one of the course it is called by. */
export function subjectOf(event: CalendarEvent, { calendars, subjects }: Data): Subject | null {
  const code = codeOf(event.title);
  return itemPaint(event, calendars, subjects).subject ?? (code ? subjects.find((one) => courseIn(one.name) === code) : null) ?? null;
}

export const isExam = (title: string) => EXAM.test(title) && !ABOUT.test(title) && !CANCELLED.test(title);
export const isQuiz = (title: string) => QUIZ.test(title);
/** Whether it is a meeting of a class, going by itself. */
export const isClass = (event: CalendarEvent, data: Data) =>
  !event.all_day && !!event.rrule && ![EXAM, ABOUT, CANCELLED].some((words) => words.test(event.title)) && (!!subjectOf(event, data) || codeOf(event.title) !== null);
