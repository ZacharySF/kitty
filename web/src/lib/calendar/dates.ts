/** Calendar date arithmetic and layout: pure functions of their arguments, no component state. */

/** Noon UTC on `YYYY-MM-DD`: day arithmetic on it never crosses a date line. */
export const dateAt = (day: string) => new Date(`${day}T12:00:00Z`);

/** `day` moved by `count` calendar days. */
export function addDays(day: string, count: number) {
  const d = dateAt(day);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}

/** How many days `to` lies after `from`. */
export const daysApart = (from: string, to: string) => Math.round((dateAt(to).getTime() - dateAt(from).getTime()) / 864e5);

/** The Monday of `day`'s week. */
export function weekStart(day: string) {
  return addDays(day, -((dateAt(day).getUTCDay() + 6) % 7));
}

/** One formatter a zone: making one costs more than all it formats. */
const walls = new Map<string, Intl.DateTimeFormat>();
/** The wall date, time, hour and minute of the instant `value` in `zone`. */
export function wallParts(value: string, zone: string) {
  let format = walls.get(zone);
  if (!format) walls.set(zone, format = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }));
  const values = format.formatToParts(new Date(value));
  const get = (key: string) => values.find((p) => p.type === key)?.value || "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    hour: Number(get("hour")),
    minute: Number(get("minute")),
  };
}

/** The `<input>` value for an instant: `YYYY-MM-DDTHH:MM` wall time in `zone`, or the date itself when all-day. */
export function localInput(value: string, allDay: boolean, zone: string) {
  if (allDay) return value;
  const p = wallParts(value, zone);
  return `${p.date}T${p.time}`;
}

/** Wall time "YYYY-MM-DDTHH:MM" moved by `minutes`. */
export const shiftWall = (wall: string, minutes: number) =>
  new Date(Date.parse(`${wall}:00Z`) + minutes * 60000).toISOString().slice(0, 16);

/** A minute of the day on the calendar's 12-hour clock: "9 AM", "9:30 AM", "12 PM"; 1440 is the next midnight. */
export function clock12(minutes: number, meridiem = true) {
  const minute = ((minutes % 1440) + 1440) % 1440;
  const [hour, rest] = [Math.floor(minute / 60), minute % 60];
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, "0")}` : ""}${meridiem ? (hour < 12 ? " AM" : " PM") : ""}`;
}

/** A span of minutes on the 12-hour clock: "11 AM – 12 PM", and "1 – 2 PM" when both ends share AM or PM (noon to midnight halves). */
export function span12(start: number, end: number) {
  const sameHalf = Math.floor(start / 720) === Math.floor(end / 720);
  return `${clock12(start, !sameHalf)} – ${clock12(end)}`;
}

/** A minute of the day as the calendar's page writes it, whose hours stand in order: "9:35", "12:00". */
export const clockOf = (minutes: number) => `${Math.floor(minutes / 60 + 11) % 12 + 1}:${String(minutes % 60).padStart(2, "0")}`;

/** A timed item placed on one day: minutes since midnight, and its lane among overlapping items. */
export type TimedPlacement<T> = { event: T; start: number; end: number; column: number; columns: number };

/**
 * Gives each of `placements` its lane, side by side: those that overlap share a group, each takes the first free
 * lane, and every one of a group spans `columns` lanes. Anything shorter than `least` minutes takes that many, the
 * room its words need. Sorts them by their start.
 */
export function inLanes<P extends { start: number; end: number; column: number; columns: number }>(placements: P[], least: (placement: P) => number): P[] {
  placements.sort((a, b) => a.start - b.start || b.end - a.end);
  let group: P[] = [];
  let laneEnds: number[] = [];
  let groupEnd = 0;
  function finishGroup() {
    for (const placement of group) placement.columns = laneEnds.length;
    group = [];
    laneEnds = [];
  }
  for (const placement of placements) {
    if (placement.start >= groupEnd) finishGroup();
    let column = laneEnds.findIndex((end) => end <= placement.start);
    if (column === -1) column = laneEnds.length;
    placement.column = column;
    laneEnds[column] = Math.max(placement.end, placement.start + least(placement));
    groupEnd = group.length ? Math.max(groupEnd, laneEnds[column]) : laneEnds[column];
    group.push(placement);
  }
  finishGroup();
  return placements;
}

/** The timed items shown on `day` (in `zone`) in their lanes; what starts before or ends after the day is clipped to it. */
export function placeTimed<T extends { start: string; end: string }>(items: T[], day: string, zone: string): TimedPlacement<T>[] {
  return inLanes(items.map((event) => {
    const start = wallParts(event.start, zone), end = wallParts(event.end, zone);
    return {
      event,
      start: start.date < day ? 0 : start.hour * 60 + start.minute,
      end: end.date > day ? 1440 : end.hour * 60 + end.minute,
      column: 0,
      columns: 1,
    };
  }), () => 30);
}
