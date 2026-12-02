import { onMount } from "svelte";
import { createQuickNote, listQuickNotes, type QuickNote } from "../../../quickNotes";
import { dayCounts, newestFirst } from "./notes";

/**
 * The quick notes every note look shows and saves to, as the classic widget does: loaded
 * on mount and again when the window regains focus (notes edited in the Quick notes view
 * or a pop-out show up), a new note saved rose, as the classic widget saves it.
 */
export class NoteFeed {
  notes = $state<QuickNote[]>([]);
  error = $state("");
  /** The last save, for screen readers (a live region). */
  status = $state("");
  readonly newest = $derived(newestFirst(this.notes));
  /** Notes per day, the last seven days; today last. */
  readonly week = $derived(dayCounts(this.notes.map((note) => note.created_at)));
  readonly today = $derived(this.week.at(-1)?.count ?? 0);

  async refresh() {
    try {
      this.notes = await listQuickNotes();
      this.error = "";
    } catch (cause) {
      this.error = (cause as Error).message;
    }
  }

  /** Saves `body` as a new note; false (with `error` set) when it could not be saved. */
  async save(body: string): Promise<boolean> {
    try {
      const note = await createQuickNote(body, "rose");
      this.notes = [note, ...this.notes.filter((item) => item.id !== note.id)];
      this.error = "";
      this.status = `Saved: ${body.slice(0, 60)}`;
      return true;
    } catch (cause) {
      this.error = (cause as Error).message;
      return false;
    }
  }
}

/** A component's note feed, kept fresh while it is mounted. */
export function noteFeed(): NoteFeed {
  const feed = new NoteFeed();
  onMount(() => {
    void feed.refresh();
    const focus = () => void feed.refresh();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  });
  return feed;
}

/**
 * A look's one field: `text` is what it holds. `submit` clears it at once so the next
 * thought can start, and puts the text back if the save fails (unless something new was typed).
 */
export class NoteDraft {
  text = $state("");
  readonly ready = $derived(this.text.trim().length > 0);

  constructor(private readonly feed: NoteFeed) {}

  async submit(): Promise<boolean> {
    const body = this.text.trim();
    if (!body) return false;
    this.text = "";
    const saved = await this.feed.save(body);
    if (!saved && !this.text.trim()) this.text = body;
    return saved;
  }
}
