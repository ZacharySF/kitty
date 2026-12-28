import { api, ApiError } from "../api";
import { addDays, dateAt } from "./dates";
import { EVENT_MINUTES } from "./drag";
import { deleteBody, lockedCalendars, type DeleteScope } from "./eventDelete";
import type { Span } from "./items";
import type { Subject } from "./palette";
import { wallAt, type QuickPlan } from "./quickAdd";
import type { Cal, CalendarEvent, CalendarTask } from "./types";

type Snapshot = { calendars: Cal[]; events: CalendarEvent[]; tasks: CalendarTask[]; subjects: Subject[] };
type Saved = { undo_id?: number; next_task?: CalendarTask | null };
/** What the page looks at: the days it reads (the end exclusive), its zone, its search. */
export type Asked = { from: string; to: string; zone: string; search: string };

/** The calendar's records as the server has them, every change to them, and what the last one left to undo. */
export class Records {
  data = $state.raw<Snapshot>({ calendars: [], events: [], tasks: [], subjects: [] });
  /** The days `data` holds; null before the first answer. */
  loaded = $state.raw<{ from: string; to: string } | null>(null);
  error = $state("");
  notice = $state("");
  pending = $state(0);
  undoId = $state<number | null>(null);
  /** What was deleted a moment ago, with the time its Undo stays. */
  removed = $state<{ id: number; left: number; title: string; what: string }[]>([]);
  /** Ticks on their way to the server: the status each task is about to have, so its box answers at once. */
  private ticks = $state.raw<Record<string, { status: string }>>({});
  tasks = $derived(this.data.tasks.map((task) => (this.ticks[task.id!] ? { ...task, status: this.ticks[task.id!].status } : task)));
  /** The calendars whose events cannot be changed here. */
  locked = $derived(lockedCalendars(this.data.calendars));
  /** How long the Undo toast of something deleted stays. */
  static readonly UNDO_MS = 8000;
  private loads = 0;
  private taskLine: Promise<unknown> = Promise.resolve();
  constructor(private asked: () => Asked) {}

  resolveTime = async (value: string, timezone = this.asked().zone, fold = 0) =>
    (await api<{ value: string }>("/calendar/time", { value, timezone, fold })).value;
  /** Reads the days the page looks at; the next load supersedes one still running. */
  load = async () => {
    const serial = ++this.loads, { from, to, zone, search } = this.asked();
    try {
      const [start, end] = await Promise.all([this.resolveTime(`${from}T00:00`), this.resolveTime(`${to}T00:00`)]);
      const result = await api<Snapshot>(`/calendar?${new URLSearchParams({ start, end, timezone: zone, search })}`);
      if (serial === this.loads) [this.data, this.loaded] = [result, { from, to }];
    } catch (cause) {
      if (serial === this.loads) this.error = cause instanceof Error ? cause.message : String(cause);
    }
  };
  run = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    this.error = this.notice = "";
    this.pending += 1;
    try {
      return await work();
    } catch (cause) {
      this.error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      this.pending -= 1;
    }
  };
  /** Runs one change, reads the days again and says what a repeating task made next. */
  changed = <T extends Saved>(work: () => Promise<T>) => this.run(async () => {
    const result = await work();
    this.undoId = result.undo_id || null;
    await this.load();
    const due = result.next_task?.due;
    if (due) this.notice = `Next one: ${this.words(due)}`;
    return result;
  });
  /** A day, or an instant with its time, in words. */
  words = (value: string) => value.length === 10
    ? new Intl.DateTimeFormat(undefined, { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(dateAt(value))
    : new Intl.DateTimeFormat(undefined, { timeZone: this.asked().zone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
  undo = async (id: number) => {
    this.removed = this.removed.filter((item) => item.id !== id);
    await this.run(async () => {
      await api("/calendar/undo", { id });
      if (this.undoId === id) this.undoId = null;
      await this.load();
    });
  };

  /** The calendar something new goes into. */
  get home() { return this.data.calendars.find((one) => one.visible && !one.read_only) ?? this.data.calendars[0]; }
  /** Puts in what the line said, as an event or a to-do. */
  add = (plan: QuickPlan, event: boolean) => {
    const calendar_id = this.home?.id ?? "personal", timezone = this.asked().zone, at = (minutes: number) => this.resolveTime(wallAt(plan.day, minutes));
    return this.changed(async () => event
      ? api<CalendarEvent>("/calendar/events", {
          title: plan.title, calendar_id, timezone, all_day: plan.start === null,
          start: plan.start === null ? plan.day : await at(plan.start),
          end: plan.start === null ? plan.endDay : await at(plan.end ?? plan.start + EVENT_MINUTES),
          description: "", location: plan.where, url: "", rrule: plan.rrule, exdates: [], privacy: "default", busy: true,
          reminders: [10], attendees: [], attachments: [], event_type: "default", google_options: {}, subject_id: null, color: null,
        })
      : api<CalendarTask>("/calendar/tasks", {
          title: plan.title, description: "", due: plan.start === null ? plan.day : await at(plan.start), timezone,
          priority: "normal", status: "todo", tags: [], project: "", subject_id: null, calendar_id,
          repeat_frequency: /^FREQ=(\w+)/.exec(plan.rrule)?.[1] ?? "", repeat_interval: 1, repeat_until: "",
        }));
  };
  /** Saves where something was dragged to; of a repeating event, this one. */
  moveEvent = (event: CalendarEvent, mode: "move" | "resize", to: Span) => this.changed(async () => {
    const all_day = to.start.length === 10;
    // The page's times are the zone's it shows, not the event's. An end that was not touched keeps its instant's distance.
    const start = mode === "resize" ? event.start : all_day ? to.start : await this.resolveTime(to.start);
    const end = all_day ? to.end! : mode === "resize" || event.all_day ? await this.resolveTime(to.end!)
      : new Date(Date.parse(start) + Date.parse(event.end) - Date.parse(event.start)).toISOString();
    return api<CalendarEvent>(`/calendar/events/${event.id}`, {
      revision: event.revision, scope: event.rrule ? "this" : "all", occurrence: event.occurrence,
      changes: all_day === event.all_day ? { start, end } : { all_day, start, end },
    });
  });
  /** Gives a task another day or time: a day, or a wall time in the page's zone. */
  moveTask = (task: CalendarTask, to: string) => this.changed(async () =>
    api<CalendarTask>("/calendar/tasks", { id: task.id, revision: task.revision, due: to.length === 10 ? to : await this.resolveTime(to) }));

  /**
   * Saves one change to a task. Changes wait for each other, so a quick second press is never lost and goes out on the
   * revision the first one left. A task changed elsewhere meanwhile (by Rika, in another window) is read again and
   * takes this change all the same: it names one thing, not the whole task.
   */
  private saveTask(id: string, change: { status: string } | { delete: true; scope?: DeleteScope }) {
    const send = () => api<CalendarTask>("/calendar/tasks", { id, revision: this.data.tasks.find((task) => task.id === id)?.revision, ...change });
    const turn = this.taskLine.then(() => this.changed(async () => {
      try {
        return await send();
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.status !== 409) throw cause;
        await this.load();
        return await send();
      }
    }));
    this.taskLine = turn;
    return turn;
  }
  /** Completes or reopens a task: shown at once, taken back with the reason when it could not be saved. */
  tick = async (task: CalendarTask) => {
    const id = task.id!, tick = { status: task.status === "done" ? "todo" : "done" };
    this.ticks = { ...this.ticks, [id]: tick };
    const saved = await this.saveTask(id, tick);
    // A later press has its own.
    if (this.ticks[id] === tick) {
      const { [id]: _, ...rest } = this.ticks;
      this.ticks = rest;
    }
    return saved;
  };
  private gone(result: Saved, title: string, what: string) {
    if (result.undo_id) this.removed = [...this.removed, { id: result.undo_id, left: Records.UNDO_MS, title, what }].slice(-3);
  }
  removeEvent = async (event: CalendarEvent, scope?: DeleteScope) => {
    const result = await this.changed(() => api<CalendarEvent>(`/calendar/events/${event.id}`, deleteBody(event, scope)));
    if (result) this.gone(result, event.title, "Event deleted");
    return !!result;
  };
  removeTask = async (task: CalendarTask, scope?: DeleteScope) => {
    const result = await this.saveTask(task.id!, scope ? { delete: true, scope } : { delete: true });
    if (result) this.gone(result, task.title, "Task deleted");
    return !!result;
  };

  /** The first thing still ahead from the day `from` on, for days with nothing on them. */
  next = async (from: string): Promise<{ title: string; at: string } | null> => {
    const { zone } = this.asked(), now = new Date().toISOString();
    const [start, end] = await Promise.all([this.resolveTime(`${from}T00:00`), this.resolveTime(`${addDays(from, 200)}T00:00`)]);
    const { events, tasks } = await api<Snapshot>(`/calendar?${new URLSearchParams({ start, end, timezone: zone })}`);
    const later = (value: string) => (value.length === 10 ? value >= from : value >= start && value > now);
    const dates = [...events.map((event) => ({ title: event.title, at: event.start })),
      ...tasks.filter((task) => task.due && task.status !== "done" && task.status !== "cancelled").map((task) => ({ title: task.title, at: task.due }))].filter(({ at }) => later(at));
    // A day sorts before its own instants: "2027-01-15" < "2027-01-15T…".
    return dates.sort((a, b) => (a.at < b.at ? -1 : 1))[0] ?? null;
  };
}
