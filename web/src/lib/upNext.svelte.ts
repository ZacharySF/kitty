import { SvelteSet } from "svelte/reactivity";
import { api } from "./api";
import { launchMath } from "./math/launch";
import { activeModules } from "./modules.svelte";
import type { Subject } from "./calendar/palette";
import type { Cal, CalendarEvent } from "./calendar/types";
import { midnight, nextRows, type Reminder, type Row, type Sources, type Task } from "./upNext";
import { viewEnabled, type View } from "./workspace";

const REFRESH_MS = 60_000;
const DAY = 86_400_000;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const isoDay = (at: number) => new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
/** The next days as the calendar has them. */
type Days = { events: CalendarEvent[]; tasks: Task[]; calendars: Cal[]; subjects: Subject[] };

/** What comes next (upNext.ts), read once for everything that shows it: the sidebar's Next block and home's cards. */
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
  /** Ticks off a task or a reminder; the next read brings back whatever the server kept. */
  async finish({ key, task, reminder }: Row): Promise<void> {
    if (this.busy.has(key)) return;
    this.busy.add(key);
    try {
      if (task) await api("/calendar/tasks", { id: task.id, revision: task.revision, status: "done" });
      else if (reminder) await api(`/reminders/${reminder.id}/complete`, {});
      await this.load();
    } catch (cause) {
      // Another window may have changed it: the list as it is now, and why the tick did not hold.
      await this.load();
      this.error = (cause as Error).message;
    } finally {
      this.busy.delete(key);
    }
  }
  /** A new task due today. */
  async add(title: string): Promise<boolean> {
    const calendars = this.sources.calendar?.calendars ?? [];
    try {
      await api("/calendar/tasks", {
        title, description: "", due: isoDay(Date.now()), timezone: zone(), priority: "normal", status: "todo", tags: [], project: "",
        subject_id: null, calendar_id: (calendars.find((item) => item.visible) ?? calendars[0])?.id ?? "personal",
        repeat_frequency: "", repeat_interval: 1, repeat_until: "",
      });
      await this.load();
      return true;
    } catch (cause) {
      this.error = (cause as Error).message;
      return false;
    }
  }
}

export const upNext = new UpNext();
