import { api } from "./api";
import type { CramCourse } from "./cram/courses";

/** A class (the server's study subject): what notes, quick notes, sheets and calendars can be filed under. */
export type NoteClass = { id: number; revision: number; name: string; color: string };

let shared: Promise<NoteClass[]> | null = null;
/** The classes, shared by every picker on the page until `fresh` asks again. */
export function loadClasses(fresh = false): Promise<NoteClass[]> {
  if (fresh || !shared) shared = api<{ subjects: NoteClass[] }>("/study/subjects").then((data) => data.subjects, (cause) => { shared = null; throw cause; });
  return shared;
}
/** The titles of Cram's courses that no class is named after yet, each once; none while Cram is away. */
export async function newCourses(classes: NoteClass[]): Promise<string[]> {
  const { courses } = await api<{ courses: CramCourse[] }>("/cram/courses").catch(() => ({ courses: [] }));
  const taken = new Set(classes.map((one) => one.name.toLowerCase()));
  return courses.map((course) => course.title).filter((title) => {
    const name = title.toLowerCase();
    return !taken.has(name) && taken.add(name);
  });
}

const COLOURS = ["#e0567a", "#4c9be8", "#46b38a", "#e2a33b", "#a07be0", "#e07b4c"];
/** Makes a class, in a colour none has yet while there is one. */
export async function createClass(name: string): Promise<NoteClass> {
  const classes = await loadClasses(true);
  const color = COLOURS.find((tone) => !classes.some((one) => one.color === tone)) ?? COLOURS[classes.length % COLOURS.length];
  const { item } = await api<{ item: NoteClass }>("/study/subjects", { action: "save", name, color });
  await loadClasses(true);
  return item;
}

/** A new note page (in the first notebook, or a new "Notes" notebook), filed under `subjectId` when given. */
export async function createNotePage(subjectId: number | null = null): Promise<number> {
  const listing = await api<{ notebooks: { id: number }[] }>("/notes");
  const notebook = listing.notebooks[0]?.id ?? (await api<{ id: number }>("/notes/notebooks", { title: "Notes" })).id;
  return (await api<{ id: number }>("/notes/pages", { notebook_id: notebook, title: "Untitled page", ...(subjectId === null ? {} : { subject_id: subjectId }) })).id;
}
