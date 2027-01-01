import { SvelteSet } from "svelte/reactivity";
import { api } from "./api";
import { launchMath } from "./math/launch";
import { activeModules } from "./modules.svelte";
import type { Subject } from "./calendar/palette";
import type { Cal, CalendarEvent } from "./calendar/types";
import { midnight, nextRows, type Reminder, type Row, type Sources, type Task } from "./upNext";
import { viewEnabled, type View } from "./workspace";

/** Takes a change back. */
export type Undo = () => Promise<void>;
const REFRESH_MS = 60_000;
const DAY = 86_400_000;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
/** The next days as the calendar has them. */
type Days = { events: CalendarEvent[]; tasks: Task[]; calendars: Cal[]; subjects: Subject[] };

/** What comes next (upNext.ts), read once for everything that shows it: the sidebar's Next block and home. */
class UpNext {
  sources = $state.raw<Sources & { calendar?: Days | null }>({});
  loaded = $state(false);
  error = $state("");
  now = $state(Date.now());
  rows = $derived(nextRows(this.sources, this.now));
  /** Rows whose change is on its way to the server. */
  busy = new SvelteSet<string>();
  #users = 0;
  #release: (() => void) | null = null;
  #request = 0;

  /** Keeps it fresh while the caller is on screen; returns the release. */
  use(): () => void {
    if (!this.#users++) {
      const wake = () => { if (!document.hidden) void this.load(); };
      const timer = setInterval(wake, REFRESH_MS);
      document.addEventListener("visibilitychange", wake);
      this.#release = () => {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", wake);
      };
      void this.load();
    }
    return () => {
      if (--this.#users) return;
      this.#release?.();
      this.#release = null;
    };
  }

  async load(): Promise<void> {
    const request = ++this.#request;
    const on = (view: View) => viewEnabled(view, activeModules.enabled) && !activeModules.missing.includes(view);
    const from = midnight(Date.now());
    try {
      const [calendar, cards, reminders, math] = await Promise.all([
        on("calendar")
          ? api<Days>(`/calendar?${new URLSearchParams({
              start: new Date(from).toISOString(), end: new Date(from + 8 * DAY).toISOString(), timezone: zone(),
            })}`)
          : null,
        on("flashcards") ? api<{ stats: { due: number } }>("/flashcards").then(({ stats }) => ({ due: stats.due })) : null,
        on("pipeline") ? api<{ due: Reminder[]; upcoming: Reminder[] }>("/reminders") : null,
        // Math is a nudge, not a deadline: if it can't be read, the rest still shows.
        on("math") ? api<{ kind: "lesson" | "review" | null; title?: string }>("/math/next").catch(() => null) : null,
      ]);
      if (request !== this.#request) return;
      this.sources = { calendar, cards, reminders, math };
      this.now = Date.now();
      this.error = "";
      this.loaded = true;
    } catch (cause) {
      if (request === this.#request) this.error = (cause as Error).message;
    }
  }

  /** Opens a row's page (Math with its lesson or practice waiting). */
  open(row: Row, onview: (view: View) => unknown): void {
    if (row.launch) launchMath(row.launch);
    onview(row.view);
  }
  /** Makes one change to a row; the next read shows what the server kept. Answers with what takes it back. */
  async #change({ key }: Row, work: () => Promise<() => Promise<unknown>>): Promise<Undo | undefined> {
    if (this.busy.has(key)) return;
    this.busy.add(key);
    try {
      const undo = await work();
      await this.load();
      return async () => {
        try { await undo(); } catch (cause) { this.error = (cause as Error).message; }
        await this.load();
      };
    } catch (cause) {
      // Another window may have changed it: the list as it is now, and why this one did not hold.
      await this.load();
      this.error = (cause as Error).message;
    } finally {
      this.busy.delete(key);
    }
  }
  #task = async (task: Task, change: Record<string, unknown>) => {
    const { undo_id } = await api<{ undo_id?: number }>("/calendar/tasks", { id: task.id, revision: task.revision, ...change });
    return () => api("/calendar/undo", { id: undo_id });
  };
  /** Ticks off a task or a reminder. */
  finish = (row: Row) => this.#change(row, async () => {
    if (row.task) return this.#task(row.task, { status: "done" });
    const at = `/reminders/${row.reminder!.id}`;
    await api(`${at}/complete`, {});
    return () => api(`${at}/reopen`, {});
  });
  /** Puts it on the day `by` days after today; a task keeps its time. */
  put = (row: Row, by: number) => this.#change(row, async () => {
    const day = new Date(), was = new Date(row.at);
    day.setDate(day.getDate() + by);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    if (row.task) return this.#task(row.task, { due: row.allDay ? date : new Date(day.setHours(was.getHours(), was.getMinutes(), 0, 0)).toISOString() });
    const at = `/reminders/${row.reminder!.id}`, { due_at } = row.reminder!;
    await api(at, { date: new Date(`${date}T12:00`).toISOString() });
    return () => api(at, { date: due_at });
  });
  /** Writes a task anew: its words, and its day or instant when one was said. */
  write = (row: Row, change: { title: string; due?: string }) => this.#change(row, () => this.#task(row.task!, change));
  /** Deletes it; of a repeating task, this one. */
  remove = (row: Row) => this.#change(row, async () => {
    if (row.task) return this.#task(row.task, { delete: true, ...(row.task.repeat_frequency ? { scope: "this" } : {}) });
    const { reminder } = await api<{ reminder: unknown }>(`/reminders/${row.reminder!.id}/delete`, {});
    return () => api("/reminders/restore", { reminder });
  });
}

export const upNext = new UpNext();
