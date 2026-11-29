import { api } from "./api";
import type { ClassFilter } from "./noteChords";

/** A class: a study subject (Study → Subjects) that notes, quick notes and sheets can belong to. */
export type NoteClass = { id: number; name: string; color: string | null };

let shared: Promise<NoteClass[]> | null = null;
/** The classes, shared by every picker on the page until `fresh` asks again. */
export function loadClasses(fresh = false): Promise<NoteClass[]> {
  if (fresh || !shared) shared = fetchClasses().catch(cause => { shared = null; throw cause; });
  return shared;
}
async function fetchClasses(): Promise<NoteClass[]> {
  const data = await api<{ subjects: { id: number; name?: string; title?: string; color?: string | null }[] }>("/study");
  return data.subjects.map(item => ({ id: item.id, name: item.name || item.title || "Class", color: item.color ?? null }));
}

/** Study → Notes' selected class, which Ctrl + N tags a new page with while Study is open. */
const FILTER_KEY = "kitty.study.notes-class";
let filter: ClassFilter = "all";
try {
  const saved = sessionStorage.getItem(FILTER_KEY);
  filter = saved === "none" ? "none" : saved && Number(saved) > 0 ? Number(saved) : "all";
} catch { /* Every note by default. */ }
export function studyClassFilter(): ClassFilter {
  return filter;
}
export function setStudyClassFilter(next: ClassFilter) {
  filter = next;
  try { sessionStorage.setItem(FILTER_KEY, String(next)); } catch { /* Kept for this page load. */ }
}

/** A new note page (in the first notebook, or a new "Notes" notebook), tagged with `subjectId` when given. */
export async function createNotePage(subjectId: number | null): Promise<number> {
  const listing = await api<{ notebooks: { id: number }[] }>("/notes");
  const notebook = listing.notebooks[0]?.id ?? (await api<{ id: number }>("/notes/notebooks", { title: "Notes" })).id;
  const body = subjectId === null ? { notebook_id: notebook, title: "Untitled page" } : { notebook_id: notebook, title: "Untitled page", subject_id: subjectId };
  return (await api<{ id: number }>("/notes/pages", body)).id;
}
