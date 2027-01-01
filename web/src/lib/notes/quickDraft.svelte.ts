import { createQuickNote, deleteQuickNote, getQuickNote, isConflict, saveQuickNote, type QuickNote, type QuickNotePatch, type Tint } from "../quickNotes";

/** One quick note while it is written: it saves itself shortly after each change, and never over another window's edit. */
export class QuickDraft {
  note = $state.raw<QuickNote | null>(null);
  body = $state("");
  tint = $state<Tint>("rose");
  pinned = $state(false);
  subject = $state<number | null>(null);
  status = $state<"saved" | "editing" | "saving" | "conflict" | "error">("saved");
  message = $state("");
  #dirty = $state(false);
  #timer: ReturnType<typeof setTimeout> | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  #onsaved: (note: QuickNote) => void;

  constructor(note: QuickNote | null, onsaved: (note: QuickNote) => void, subject: number | null = null) {
    this.#onsaved = onsaved;
    this.subject = subject;
    if (note) this.#adopt(note);
  }
  get unsaved(): boolean { return this.#dirty || this.status === "error" || this.status === "conflict"; }
  #adopt(next: QuickNote) {
    this.note = next;
    this.body = next.body;
    this.tint = next.tint;
    this.pinned = next.pinned;
    this.subject = next.subject_id;
    this.#dirty = false;
    this.status = "saved";
  }
  /** The note as another window left it; what is typed here and not saved yet stays. */
  receive(next: QuickNote) {
    if (!this.#dirty && this.status !== "conflict" && (!this.note || next.revision > this.note.revision)) this.#adopt(next);
  }
  type(body: string) {
    this.body = body;
    this.#dirty = true;
    this.status = "editing";
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), 450);
  }
  /** Changes its colour, pin or class. */
  set(patch: Pick<QuickNotePatch, "tint" | "pinned" | "subject_id">) {
    if (patch.tint) this.tint = patch.tint;
    if (patch.pinned !== undefined) this.pinned = patch.pinned;
    if (patch.subject_id !== undefined) this.subject = patch.subject_id;
    // An empty new note keeps the choice until it has words.
    return this.note ? this.flush(patch) : Promise.resolve(true);
  }
  /** Saves what is pending; false when it could not. */
  flush(patch: QuickNotePatch = {}): Promise<boolean> {
    clearTimeout(this.#timer);
    this.#queue = this.#queue.then(async () => {
      if (this.status === "conflict") return;
      const body = this.body;
      try {
        if (!this.note) {
          if (!body.trim()) { this.#dirty = false; return; }
          this.status = "saving";
          this.note = await createQuickNote(body, this.tint, this.subject);
          if (this.pinned) this.note = await saveQuickNote(this.note, { pinned: true });
        } else {
          const changes: QuickNotePatch = this.#dirty ? { ...patch, body } : patch;
          if (!Object.keys(changes).length) return;
          this.status = "saving";
          this.note = await saveQuickNote(this.note, changes);
        }
        if (this.body === body) this.#dirty = false;
        this.status = this.#dirty ? "editing" : "saved";
        this.#onsaved(this.note);
      } catch (cause) {
        this.status = isConflict(cause) ? "conflict" : "error";
        this.message = cause instanceof Error ? cause.message : "Could not save this note.";
      }
    });
    return this.#queue.then(() => this.status === "saved" || this.status === "editing");
  }
  /** After a conflict: the other window's text, or this one's over it. */
  async resolve(mine: boolean) {
    if (!this.note) return;
    try {
      const latest = await getQuickNote(this.note.id);
      if (!mine) { this.#adopt(latest); this.#onsaved(latest); return; }
      this.note = latest;
      this.status = "editing";
      this.#dirty = true;
      await this.flush({ tint: this.tint, pinned: this.pinned, subject_id: this.subject });
    } catch (cause) { this.status = "error"; this.message = (cause as Error).message; }
  }
  /** Lets go of what could not be saved: back to the note as it was last stored. */
  discard() {
    clearTimeout(this.#timer);
    this.body = "";
    this.#dirty = false;
    this.status = "saved";
    if (this.note) this.#adopt(this.note);
  }
  async retry() { this.status = "editing"; await this.flush(); }
  async remove(): Promise<boolean> {
    await this.flush();
    try { if (this.note) await deleteQuickNote(this.note); return true; }
    catch (cause) { this.status = isConflict(cause) ? "conflict" : "error"; this.message = (cause as Error).message; return false; }
  }
  /** Before something else takes its place: saves to the last word, and a note left without words is deleted. False when it could not. */
  async leave(): Promise<boolean> {
    do { if (!(await this.flush())) return false; } while (this.unsaved);
    return !this.note || !!this.body.trim() || this.remove();
  }
  /** The window or the page goes: what is typed is saved on the way out. */
  dispose() { clearTimeout(this.#timer); if (this.#dirty) void this.flush(); }
}
