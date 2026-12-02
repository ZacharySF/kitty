import { SvelteSet } from "svelte/reactivity";
import { api } from "../../../api";
import { launchMath, type MathLaunch } from "../../../math/launch";
import { activeModules } from "../../../modules.svelte";
import { viewEnabled, type View } from "../../../workspace";

/**
 * Up next's data for its looks, read exactly as HomeUpNext reads it: open dated tasks and
 * job-search reminders (overdue ones on top), cards due, Math's nudges, then the next seven days
 * of the calendar. A row keeps what its own page needs to act on it: a task completes or moves
 * a day on, a reminder completes or snoozes a day; anything else opens its page.
 */

type Event = { id: string; occurrence?: string; title: string; start: string; all_day: boolean; calendar_id: string; source_key?: string | null };
type Task = { id: string; title: string; due: string; status: string; revision: number; completed_at?: string | null };
type Reminder = { id: number; kind: string; due_at: string; label: string };
type MathNext = { kind: "lesson" | "review" | null; topic_id?: string; title?: string };
type MathHistory = { sprints: { finished_at: string }[]; streak_days: number };

export type Row = {
  key: string;
  title: string;
  /** The row's kind as the shipped widget names it: "Task", "Cards", "Follow-up", "Deadline"… */
  kind: string;
  at: number;
  allDay: boolean;
  when: string;
  tone: string;
  view: View;
  overdue?: boolean;
  launch?: MathLaunch;
  /** Cards due, for a row that counts them. */
  count?: number;
  task?: { id: string; revision: number; due: string };
  reminder?: number;
};

const DAY = 86_400_000;
/** Calendar copies from other modules, named by the key their source gives them. */
const SOURCES: [RegExp, string][] = [
  [/^(job|opportunity):.*:deadline$/, "Deadline"],
  [/^application:.*:next_action_at$/, "Follow-up"],
  [/^application:/, "Applied"],
  [/^reminder:/, "Reminder"],
  [/^status:/, "Interview"],
];
/** Each kind's icon (lib/icons.ts) and its name for a group of them. */
const KINDS: Record<string, { icon: string; plural: string }> = {
  Task: { icon: "notes", plural: "Tasks" },
  Cards: { icon: "flashcards", plural: "Cards" },
  Math: { icon: "math", plural: "Math" },
  Sprint: { icon: "math", plural: "Sprints" },
  "Follow-up": { icon: "mail", plural: "Follow-ups" },
  Reminder: { icon: "clock", plural: "Reminders" },
  Deadline: { icon: "calendar", plural: "Deadlines" },
  Applied: { icon: "applications", plural: "Applications" },
  Interview: { icon: "applications", plural: "Interviews" },
  Event: { icon: "calendar", plural: "Events" },
};
export const kindIcon = (kind: string) => KINDS[kind]?.icon ?? "calendar";
export const kindPlural = (kind: string) => KINDS[kind]?.plural ?? kind;

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
/** A row's main action and the glyph its button draws. */
export type Verb = "Done" | "Start" | "Open";
export const VERB_GLYPH = { Done: "check", Start: "play", Open: "open" } as const;
export const midnight = (at: number) => {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
};
/** `at`'s local day moved by `days` (a calendar day, so a clock change keeps the wall time). */
const shift = (at: number, days: number) => {
  const day = new Date(at);
  day.setDate(day.getDate() + days);
  return day.getTime();
};
const isoDay = (at: number) => {
  const day = new Date(at);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};
/** "YYYY-MM-DD" is a local all-day date; anything else is an instant. */
const instant = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00`).getTime() : Date.parse(value));
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export class UpNext {
  rows = $state<Row[] | null>(null);
  error = $state("");
  now = $state(Date.now());
  /** Open tasks due today or before, and the tasks done today: the day ring's share. */
  today = $state({ done: 0, open: 0 });
  /** Rows whose change is on its way to the server. */
  pending = new SvelteSet<string>();
  #calendar = $state(false);
  #request = 0;

  /** A day as the shipped widget says it: "Yesterday", "Today 16:00", "Fri 4 Dec". */
  day(at: number, allDay: boolean) {
    const offset = Math.round((midnight(at) - midnight(this.now)) / DAY);
    const name = offset === -1 ? "Yesterday" : offset === 0 ? "Today" : offset === 1 ? "Tomorrow"
      : new Date(at).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
    return allDay ? name : `${name} ${clock(at)}`;
  }
  /** A timed item within the next day counts down; an overdue one says so. */
  soon(row: Row) {
    if (row.overdue) return "overdue";
    if (row.allDay || row.at - this.now > DAY || row.at < this.now) return "";
    return `in ${this.span(row.at - this.now)}`;
  }
  /** "38m", "2h 38m". */
  span(ms: number) {
    const minutes = Math.max(1, Math.round(ms / 60_000));
    return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`;
  }
  /** Its second line: when it is due, or since when it has been late. */
  line(row: Row) {
    if (!row.overdue) return row.when;
    const since = this.day(row.at, true);
    return `Overdue since ${/^(Yesterday|Today)$/.test(since) ? since.toLowerCase() : since}`;
  }
  /** The row's one big number and what it counts: cards due, a countdown, days late or to go. */
  figure(row: Row): { big: string; unit: string } {
    if (row.count !== undefined) return { big: String(row.count), unit: "cards due" };
    if (row.overdue) {
      const late = Math.round((midnight(this.now) - midnight(row.at)) / DAY);
      return late >= 1 ? { big: `${late}d`, unit: "overdue" } : { big: this.span(this.now - row.at), unit: "overdue" };
    }
    if (!row.allDay && row.at > this.now && row.at - this.now <= DAY) return { big: this.span(row.at - this.now), unit: `until ${clock(row.at)}` };
    const ahead = Math.round((midnight(row.at) - midnight(this.now)) / DAY);
    return ahead >= 1 ? { big: `${ahead}d`, unit: row.when } : { big: "Today", unit: row.when };
  }
  /** The last day the rows reach, for "due by Fri". */
  by() {
    const last = this.rows?.at(-1);
    if (!last) return "";
    const offset = Math.round((midnight(last.at) - midnight(this.now)) / DAY);
    return offset <= 0 ? "due today" : offset === 1 ? "due by tomorrow" : `due by ${new Date(last.at).toLocaleDateString([], { weekday: "short" })}`;
  }

  /** A task or a reminder takes Done (marked done, or complete) and Later (a day on). */
  canFinish = (row: Row) => !!row.task || row.reminder !== undefined;
  /** The row's main action: Done for a task or reminder, Start for cards and Math, Open for the rest. */
  verb(row: Row): Verb {
    return this.canFinish(row) ? "Done" : row.launch || row.count ? "Start" : "Open";
  }
  /** Its main action, run: finish, or open its page. */
  act(row: Row, onview?: (view: View) => unknown) {
    return this.canFinish(row) ? this.finish(row) : this.open(row, onview);
  }
  /** Where Later moves it: a task to the day after its due day (or after today, once late), at its
   *  own time; a reminder a day past the later of its due time and now, as the server snoozes it. */
  #deferred(row: Row) {
    if (row.reminder !== undefined) return shift(Math.max(row.at, this.now), 1);
    return shift(row.at, Math.max(0, Math.round((midnight(this.now) - midnight(row.at)) / DAY)) + 1);
  }
  /** Later's name: "Move to Tomorrow", "Move to Sat 5 Dec". */
  deferLabel(row: Row) {
    const name = this.day(this.#deferred(row), true);
    return `Move to ${name === "Tomorrow" ? "tomorrow" : name}`;
  }
  /** A task can be added while the calendar is on. */
  get canAdd() {
    return this.#calendar;
  }

  /** Opens the row's page (Math with its lesson, practice or sprint waiting). */
  open(row: Row, onview?: (view: View) => unknown) {
    if (row.launch) launchMath(row.launch);
    onview?.(row.view);
  }

  async finish(row: Row) {
    await this.#change(row, () => row.task
      ? api("/calendar/tasks", { id: row.task.id, revision: row.task.revision, status: "done" })
      : api(`/reminders/${row.reminder}/complete`, {}));
  }
  async defer(row: Row) {
    const at = this.#deferred(row);
    await this.#change(row, () => row.task
      ? api("/calendar/tasks", { id: row.task.id, revision: row.task.revision, due: row.allDay ? isoDay(at) : new Date(at).toISOString() })
      : api(`/reminders/${row.reminder}/snooze`, {}));
  }
  /** A new task due today; false when it could not be saved. */
  async add(title: string) {
    const text = title.trim();
    if (!text || !this.#calendar) return false;
    try {
      const calendars = (await api<{ calendars: { id: string; visible: unknown }[] }>(`/calendar?${new URLSearchParams({
        start: new Date(midnight(Date.now())).toISOString(), end: new Date(shift(midnight(Date.now()), 1)).toISOString(), timezone: zone(),
      })}`)).calendars;
      const calendar_id = (calendars.find((item) => item.visible) ?? calendars[0])?.id ?? "personal";
      await api("/calendar/tasks", {
        title: text, description: "", due: isoDay(Date.now()), timezone: zone(), priority: "normal", status: "todo", tags: [], project: "",
        subject_id: null, calendar_id, repeat_frequency: "", repeat_interval: 1, repeat_until: "",
      });
      this.error = "";
      await this.load();
      return true;
    } catch (cause) {
      this.error = (cause as Error).message;
      return false;
    }
  }
  /** The row leaves at once; the next read brings back whatever the server kept. */
  async #change(row: Row, work: () => Promise<unknown>) {
    if (this.pending.has(row.key)) return;
    this.pending.add(row.key);
    try {
      await work();
      this.rows = this.rows?.filter((item) => item.key !== row.key) ?? null;
      this.error = "";
    } catch (cause) {
      this.error = (cause as Error).message;
    } finally {
      this.pending.delete(row.key);
    }
    await this.load();
  }

  async load() {
    const serial = ++this.#request;
    const enabled = activeModules.enabled;
    const today = midnight(Date.now());
    const tomorrow = shift(today, 1);
    const end = shift(today, 8);
    try {
      const [calendar, cards, reminders, mathNext, sprints] = await Promise.all([
        viewEnabled("calendar", enabled)
          ? api<{ events: Event[]; tasks: Task[]; calendars: { id: string; color: string }[] }>(`/calendar?${new URLSearchParams({
              start: new Date(tomorrow).toISOString(), end: new Date(end).toISOString(), timezone: zone(),
            })}`)
          : null,
        viewEnabled("flashcards", enabled) ? api<{ stats: { due: number } }>("/flashcards") : null,
        viewEnabled("reminders", enabled) ? api<{ due: Reminder[]; upcoming: Reminder[] }>("/reminders") : null,
        // Math is a nudge, not a deadline: if it can't be read, the rest of Up next still shows.
        viewEnabled("math", enabled) ? api<MathNext>("/math/next").catch(() => null) : null,
        viewEnabled("math", enabled) ? api<MathHistory>(`/math/sprints/history?${new URLSearchParams({ timezone: zone() })}`).catch(() => null) : null,
      ]);
      if (serial !== this.#request) return;
      this.now = Date.now();
      this.#calendar = !!calendar;
      const now = this.now;
      const colours = new Map(calendar?.calendars.map((item) => [item.id, item.color]) ?? []);
      const next: Row[] = [];
      let done = 0;
      let open = 0;
      for (const task of calendar?.tasks ?? []) {
        if (task.status === "done" && task.completed_at && Date.parse(task.completed_at) >= today) done++;
        if (!task.due || task.status === "done" || task.status === "cancelled") continue;
        const at = instant(task.due);
        const allDay = task.due.length === 10;
        if (at < tomorrow) open++;
        if (!(at < end)) continue;
        next.push({ key: `task:${task.id}`, title: task.title, kind: "Task", at, allDay, when: this.day(at, allDay), tone: "var(--accent)", view: "calendar",
          overdue: allDay ? at < today : at < now, task: { id: task.id, revision: task.revision, due: task.due } });
      }
      if (cards?.stats.due) next.push({ key: "cards", title: "Flashcards", kind: "Cards", at: today, allDay: true, when: `${cards.stats.due} due`, tone: "var(--c4)",
        view: "flashcards", count: cards.stats.due });
      if (mathNext?.kind)
        next.push({ key: "math:next", title: mathNext.kind === "lesson" ? "Math: next lesson" : "Math: review due", kind: "Math", at: today, allDay: true,
          when: mathNext.title ?? "", tone: "var(--c3)", view: "math", launch: mathNext.kind === "lesson" ? "lesson" : "practice" });
      // The streak nudge only shows on a day without a sprint yet.
      if (sprints?.sprints.length && !sprints.sprints.some((run) => Date.parse(run.finished_at) >= today))
        next.push({ key: "math:streak", title: sprints.streak_days ? `Sprint today to keep your ${sprints.streak_days}-day streak` : "Start a sprint streak today",
          kind: "Sprint", at: today, allDay: true, when: "mental math", tone: "var(--c3)", view: "math", launch: "sprint" });
      for (const reminder of [...(reminders?.due ?? []), ...(reminders?.upcoming ?? [])]) {
        const at = Date.parse(reminder.due_at);
        if (!(at < end)) continue;
        next.push({ key: `reminder:${reminder.id}`, title: reminder.label, kind: reminder.kind === "followup" ? "Follow-up" : "Reminder", at, allDay: false,
          when: this.day(at, false), tone: "var(--c3)", view: "reminders", overdue: at < now, reminder: reminder.id });
      }
      for (const event of calendar?.events ?? []) {
        const at = instant(event.start);
        // Today's events are the agenda's; Up next starts tomorrow. Reminders read directly are not repeated.
        if (!(at >= tomorrow && at < end) || (reminders && event.source_key?.startsWith("reminder:"))) continue;
        const kind = SOURCES.find(([pattern]) => pattern.test(event.source_key ?? ""))?.[1];
        // A copied deadline or reminder is titled "Kind · …"; the kind already says it.
        const title = kind ? event.title.replace(/^[^·]+·\s*/, "") : event.title;
        next.push({ key: `event:${event.id}:${event.occurrence ?? event.start}`, title, kind: kind ?? "Event", at, allDay: event.all_day, when: this.day(at, event.all_day),
          tone: colours.get(event.calendar_id) || "var(--c2)", view: "calendar" });
      }
      this.rows = next.sort((a, b) => a.at - b.at);
      this.today = { done, open };
      this.error = "";
    } catch (cause) {
      if (serial === this.#request) this.error = (cause as Error).message;
    }
  }
}
