/** His pages for an exam, as `/notes/exam` gives them (server/src/notes/exam.rs), and how they are asked for. */
import { api } from "../api.ts";
import type { CalendarEvent } from "../calendar/types.ts";
import type { CanvasElement } from "../notesCanvas.ts";
import type { Slide } from "../ink/slides.ts";
import type { Data } from "../classes/course.ts";
import { reach, scopeOf, type Scope } from "./exam.ts";

/** What was read of a line, by its strokes; `latex` is null for words. */
export type ReadLine = { id: number; strokes: string[]; text: string; latex: string | null };
export type ExamPage = {
  id: number;
  title: string;
  /** When most of it was written, in ms. */
  at: number;
  /** What can be seen on it and is his, the lowest first. */
  elements: CanvasElement[];
  slides: Slide[];
  /** While Handwriting is on. */
  lines: ReadLine[];
  /** What he erased `at` a moment and wrote again. */
  rewritten: { at: number; strokes: CanvasElement[] }[];
  /** How many problems were found on a part of it, by the name of its ink. */
  asked: Record<string, number>;
};
export type Night = { hand: boolean; pages: ExamPage[] };

/** Which pages belong to this event, by the calendar of the year before it. */
export async function scopeFor(event: CalendarEvent): Promise<Scope> {
  return scopeOf(event, await api<Data>(`/calendar?${new URLSearchParams({ ...reach(event), hidden: "1" })}`));
}
let last: { of: string; night: Promise<Night> } | undefined;
/** The pages of an exam. `again`: as they are now; else those that were asked for last, if they are the same exam's. */
export function nightOf({ subjects, from, to }: Scope, again = false): Promise<Night> {
  const of = String(new URLSearchParams({ subjects: subjects.join(","), from: String(from), to: String(to) }));
  if (again || last?.of !== of) {
    const night = api<Night>(`/notes/exam?${of}`);
    last = { of, night };
    night.catch(() => { if (last?.night === night) last = undefined; });
  }
  return last.night;
}
