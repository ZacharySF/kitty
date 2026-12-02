import { api } from "./api";

export const TINTS = ["rose", "lilac", "sky", "mint", "honey", "frost"] as const;
export type Tint = (typeof TINTS)[number];
export type QuickNote = {
  id: number;
  body: string;
  tint: Tint;
  pinned: boolean;
  /** The class (study subject) it belongs to; null for none. */
  subject_id: number | null;
  revision: number;
  created_at: string;
  updated_at: string;
};
export type QuickNotePatch = Partial<Pick<QuickNote, "body" | "tint" | "pinned" | "subject_id">>;

/** Every quick note, or one class's (`"none"`: notes without a class). */
export const listQuickNotes = (subjectId?: number | "none") =>
  api<{ notes: QuickNote[] }>(subjectId === undefined ? "/quick-notes" : `/quick-notes?subject_id=${subjectId}`).then(data => data.notes);
export const getQuickNote = (id: number) => api<QuickNote>(`/quick-notes/${id}`);
export const createQuickNote = (body: string, tint: Tint, subjectId: number | null = null) =>
  api<QuickNote>("/quick-notes/create", subjectId === null ? { body, tint } : { body, tint, subject_id: subjectId });
export const saveQuickNote = (note: QuickNote, patch: QuickNotePatch) =>
  api<QuickNote>("/quick-notes/save", { id: note.id, revision: note.revision, ...patch });
export const deleteQuickNote = (note: QuickNote) =>
  api<{ ok: true }>("/quick-notes/delete", { id: note.id, revision: note.revision });

export function isConflict(cause: unknown) {
  return (cause as { status?: number } | null)?.status === 409;
}

/** The desktop app turns this into a transparent floating window; browsers open a popup. */
/** The class a new note in the next quick-note window starts with (localStorage reaches the new window). */
const WINDOW_CLASS_KEY = "kitty.quick-note.class";
export function popOutQuickNote(id?: number, subjectId: number | null = null) {
  try {
    if (!id && subjectId !== null) localStorage.setItem(WINDOW_CLASS_KEY, String(subjectId));
    else localStorage.removeItem(WINDOW_CLASS_KEY);
  } catch { /* The window still opens, without a class. */ }
  const route = id ? `quick-note/${id}` : "quick-note";
  window.open(`/#${route}`, `kitty-${route.replace("/", "-")}`, "popup=yes,width=380,height=460");
}

/** First non-empty line, for titles and accessible names. */
export function noteTitle(body: string) {
  return body.split("\n").map(line => line.trim()).find(Boolean)?.slice(0, 80) || "Empty note";
}

/** The class handed to this quick-note window by `popOutQuickNote`, read once. */
export function takeWindowClass(): number | null {
  try {
    const value = Number(localStorage.getItem(WINDOW_CLASS_KEY));
    localStorage.removeItem(WINDOW_CLASS_KEY);
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch { return null; }
}

/** Capture and the Quick notes board share this reversible, per-browser window preference. */
const OWN_WINDOW_KEY = "kitty.quick-notes.own-window";
export const QUICK_NOTES_PREFERENCE_EVENT = "kitty-quick-notes-preference";
export function quickNotesOwnWindow(): boolean {
  try { return localStorage.getItem(OWN_WINDOW_KEY) === "1"; } catch { return false; }
}
export function setQuickNotesOwnWindow(on: boolean) {
  try { localStorage.setItem(OWN_WINDOW_KEY, on ? "1" : "0"); } catch { /* Applies until reload. */ }
  window.dispatchEvent(new Event(QUICK_NOTES_PREFERENCE_EVENT));
}
