/** What stands on each day, from the calendar's records: pure functions, no component state. */
import { addDays, clockOf, wallParts } from "./dates.ts";
import { eventKey, taskKey } from "./eventDelete.ts";
import type { CalendarEvent, CalendarTask } from "./types.ts";

export type Item = {
  /** One drawn piece, the same while it is moved: an event past midnight has two. */
  key: string;
  /** What a press and the keys mean by it (`eventKey`, `taskKey`). */
  of: string;
  kind: "event" | "task";
  title: string;
  day: string;
  /** Which of its days this one is, from 0. */
  nth: number;
  /** Minutes since the day's midnight; null all day. */
  from: number | null;
  /** Null for what has no length: a to-do. */
  to: number | null;
  /** Its times in words, "9:35 – 10:50"; empty all day. */
  when: string;
  /** Its colour, `#rrggbb`. */
  color: string;
  done: boolean;
  past: boolean;
  /** Not there yet: what is being written in the line, or a time being picked. */
  faint: boolean;
};
/** When something is, in the page's zone: days, or wall times `YYYY-MM-DDTHH:MM`. The end is exclusive; a to-do has none. */
export type Span = { start: string; end: string | null };

export const minuteOf = (wall: string) => Number(wall.slice(11, 13)) * 60 + Number(wall.slice(14, 16));
const wallOf = (value: string, zone: string) => {
  if (value.length === 10) return value;
  const { date, time } = wallParts(value, zone);
  return `${date}T${time}`;
};
export const spanOf = (event: Pick<CalendarEvent, "start" | "end">, zone: string): Span => ({ start: wallOf(event.start, zone), end: wallOf(event.end, zone) });

type Thing = Pick<Item, "of" | "kind" | "title" | "color" | "done" | "faint"> & Span;
/** A thing's pieces, one a day; `now` is the wall time that parts what is over from what is not. */
function pieces({ start, end, ...thing }: Thing, now: string): Item[] {
  const past = thing.kind === "task" ? thing.done : !thing.faint && (end ?? start) <= (start.length === 10 ? now.slice(0, 10) : now);
  const piece = (day: string, from: number | null, to: number | null, when: string, n: number): Item => ({ ...thing, key: `${thing.of} ${n}`, nth: n, day, from, to, when, past });
  if (end === null) return [piece(start.slice(0, 10), start.length === 10 ? null : minuteOf(start), null, start.length === 10 ? "" : clockOf(minuteOf(start)), 0)];
  const all: Item[] = [];
  if (start.length === 10) {
    for (let day = start; day < end && all.length < 400; day = addDays(day, 1)) all.push(piece(day, null, null, "", all.length));
    return all;
  }
  const when = `${clockOf(minuteOf(start))} – ${clockOf(minuteOf(end))}`, [first, last] = [start.slice(0, 10), end.slice(0, 10)];
  for (let day = first; day <= last && all.length < 400; day = addDays(day, 1)) {
    const to = day === last ? minuteOf(end) : 1440;
    if (to || day === first) all.push(piece(day, day === first ? minuteOf(start) : 0, to, when, all.length));
  }
  return all;
}

/** A thing written in the line or picked on the page, before it is saved. */
export type Faint = Span & { kind: Item["kind"]; title: string; color: string };
/** Every day's things: what lasts all day first, then by the time they begin. */
export function itemsByDay({ events, tasks, zone, now, color, moved, faint }: {
  events: CalendarEvent[];
  tasks: CalendarTask[];
  zone: string;
  /** The wall time in `zone`. */
  now: string;
  color: (item: CalendarEvent | CalendarTask) => string;
  /** What is being dragged, and where to. */
  moved?: (Span & { of: string }) | null;
  faint?: Faint | null;
}): Map<string, Item[]> {
  const days = new Map<string, Item[]>();
  const add = (thing: Thing) => {
    for (const item of pieces(thing, now)) {
      const day = days.get(item.day);
      if (day) day.push(item);
      else days.set(item.day, [item]);
    }
  };
  for (const event of events) {
    const of = eventKey(event), at = moved?.of === of ? moved : spanOf(event, zone);
    add({ of, kind: "event", title: event.title, color: color(event), done: false, faint: false, start: at.start, end: at.end });
  }
  for (const task of tasks) {
    const of = taskKey(task), at = moved?.of === of ? moved.start : task.due && wallOf(task.due, zone);
    if (at && task.status !== "cancelled") add({ of, kind: "task", title: task.title, color: color(task), done: task.status === "done", faint: false, start: at, end: null });
  }
  if (faint) add({ of: "faint", faint: true, done: false, ...faint });
  for (const items of days.values()) items.sort((a, b) => (a.from ?? -1) - (b.from ?? -1));
  return days;
}
