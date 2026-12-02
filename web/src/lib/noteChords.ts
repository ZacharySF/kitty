/** The workspace chords for search, notes and quick notes (App.svelte acts on the answer):
 *  Ctrl + Space opens enabled Math on home and search otherwise (Ctrl + K is search everywhere),
 *  Ctrl + Shift + Space arranges the page, Ctrl + N starts a note page, Ctrl + Shift + N a quick note. */
type ChordKey = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;
export type NoteChord = "palette" | "math" | "page-edit" | "new-note" | "quick-note";
/** Study → Notes' class filter: one class, notes without one, or every note. */
export type ClassFilter = number | "none" | "all";

/** What a chord does on `view`; null leaves it to the page (terminals and open dialogs keep every chord). */
export function noteChord(event: ChordKey, view: string, guard: { terminal: boolean; modal: boolean; mathEnabled?: boolean }): NoteChord | null {
  if (guard.terminal || guard.modal || event.altKey) return null;
  // Ctrl + Space is Ctrl only (Cmd + Space is the macOS launcher); N and K take Cmd too.
  if (event.code === "Space") {
    if (!event.ctrlKey || event.metaKey) return null;
    return event.shiftKey ? "page-edit" : view === "today" && guard.mathEnabled !== false ? "math" : "palette";
  }
  if (!(event.ctrlKey || event.metaKey)) return null;
  const key = event.key.toLowerCase();
  if (key === "k") return "palette";
  if (key === "n") return event.shiftKey ? "quick-note" : "new-note";
  return null;
}

/** The class a Ctrl + N page is tagged with: Study's selected class, only while Study is the page. */
export function newNoteClass(view: string, filter: ClassFilter): number | null {
  return view === "study" && typeof filter === "number" ? filter : null;
}

/** Ctrl + Shift + N: no capture when its view is disabled; otherwise use the remembered window choice. */
export function quickNoteTarget(ownWindowDefault: boolean, enabled = true): "popover" | "window" | null {
  return enabled ? ownWindowDefault ? "window" : "popover" : null;
}
