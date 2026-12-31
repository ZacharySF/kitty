/**
 * Where everything on the calendar's page stands: a day or a week as columns without lines, a month and a year in the
 * same hand. Pure geometry in px; Sheet.svelte writes it as elements and the zoom (stage.ts) draws it on a canvas.
 */
import { addDays, clockOf, dateAt, daysApart, inLanes, weekStart } from "./dates.ts";
import type { Spot } from "./drag.ts";
import type { Item } from "./items.ts";
import { ASIDE, fitWords, type Measure, type Words } from "./words.ts";
import type { CalendarView } from "./views.ts";
import type { Rect } from "./zoom.ts";

export type Page = {
  w: number;
  h: number;
  /** The room the foot takes of `h`: the line to write in, the pill. */
  foot: number;
  /** Device pixels to one of the page's: blocks begin and end on whole ones, so their dots stay sharp. */
  ratio: number;
  /** Settings → Look → Text size: Larger. */
  large: boolean;
  measure: Measure;
  today: string;
  minute: number;
  locale?: string;
};
export type Box = Rect & {
  item: Item;
  /** A band that thins out over its length; the same small and without words, in a month; or words alone, for a whole day. */
  look: "band" | "dots" | "word";
  /** How much of a band is solid: what stands under its words. */
  solid: number;
  words: Words;
  /** Among the hours, which may scroll; else in the rows over them. */
  timed: boolean;
};
/** `name`: the weekday a date stands beside, always as quiet as an hour. */
export type Label = { key: string; name?: string; text: string; x: number; y: number; look: "day" | "date" | "hour" | "tiny"; tone: "ink" | "muted" | "subtle"; day?: string; timed?: boolean };
export type Sheet = {
  view: SheetView;
  boxes: Box[];
  labels: Label[];
  /** A month's days, each pressed as a whole. */
  cells: (Rect & { day: string })[];
  /** How many of a day's things there was no room for. */
  more: { day: string; count: number; x: number; y: number }[];
  now: { x: number; y: number; w: number } | null;
  /** Where the part that scrolls begins, how much of it there is room for, and how high the whole of it is. */
  top: number;
  room: number;
  height: number;
  /**
   * A day's or a week's hours. `shown` are the ones the page is made for, the first of them at `top`; the others lie over
   * and under them. `high` is one hour, `over` what lies over the first shown, `opens` how far down they stand at first.
   */
  hours: { shown: [number, number]; high: number; over: number; opens: number } | null;
  /** Nothing stands on any of these days. */
  bare: boolean;
  /** What lies at a point, once the hours went on by `scrolled` px. */
  spot: (x: number, y: number, scrolled?: number) => Spot;
  /** How far down a day's minute stands, where hours are drawn. */
  at: (day: string, minute: number) => number;
  /** The place a day has, which a closer view grows out of. */
  rect: (day: string) => Rect;
};
export type SheetView = Extract<CalendarView, "day" | "week" | "month" | "year">;
type Items = (day: string) => Item[];

const NARROW = 560;
const pad = (w: number) => (w < NARROW ? 14 : 32);
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const format = (day: string, options: Intl.DateTimeFormatOptions, locale?: string) => new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(dateAt(day));
export const type = (large: boolean) => (large ? { name: 15, when: 14, line: 19 } : { name: 14, when: 13, line: 18 });
/** Inside a band: what is free beside its words, above and under them, a to-do's box and the gap after it. */
export const OVER = 2, CHECK = 14, CHECK_GAP = 6;
/** From this width on the time stands beside the name, and from this one the x has room beside both. */
const BESIDE = 184;
export const ROOMY = 260;
export const insetOf = (room: number) => (room < 80 ? 4 : room < BESIDE ? 6 : 9);
/** How much of a month's band is solid. */
const SMALL_SOLID = 6;

/** The first and the last hour a page is made for: at least 8 to 5, longer only where something in sight begins earlier or ends later. */
export function hoursInSight(items: Item[]): [number, number] {
  let [first, last] = [8, 17];
  for (const { from, to } of items) if (from !== null) {
    first = Math.min(first, Math.floor(from / 60));
    last = Math.max(last, Math.min(24, Math.ceil((to ?? from) / 60)));
  }
  return [first, last];
}
/** An hour is never lower than this, one line of words and a hair; in a window too low for that, not all of the page's hours are seen at once. */
const LOWEST_HOUR = 26;
/** The hours' own box begins this much over the first of them, whose number stands across its line. */
export const ACROSS = 12;
/** A day's things with a time, side by side where they overlap; `high` is the least each takes, in px of `hour`. */
const lanesOf = (items: Item[], hour: number, high: (item: Item) => number) =>
  inLanes(items.filter((item) => item.from !== null).map((item) => ({ item, start: item.from!, end: item.to ?? item.from!, column: 0, columns: 1 })), ({ item }) => (high(item) / hour) * 60);

/** Days side by side, made for `hours`. */
export function columns(view: "day" | "week", days: string[], items: Items, page: Page, hours = hoursInSight(days.flatMap(items))): Sheet {
  const { w, ratio, measure, today, minute } = page, size = type(page.large);
  const snap = (value: number) => Math.round(value * ratio) / ratio;
  const left = pad(w) + (w < NARROW ? 36 : 40), wide = (w - left - (w < NARROW ? 4 : 16)) / days.length, gap = wide < 80 ? 3 : 8;
  const row = 2 * OVER + size.line;
  const at = (n: number) => left + n * wide, bottom = page.h - page.foot;
  const boxes: Box[] = [], labels: Label[] = [], more: Sheet["more"] = [];
  /** The words of a thing in a band `room` wide, in at most `most` lines: up to its right edge before they break. */
  const words = (item: Item, room: number, most: number) =>
    fitWords(item.title, item.kind === "event" ? item.when : "", room - insetOf(room) - (item.kind === "task" ? CHECK + CHECK_GAP : 0), most, size, measure, insetOf(room) + (room > ROOMY ? ASIDE : 0), room >= BESIDE);
  const lines = (said: Words) => Math.max(1, said.name.length + (said.beside ? 0 : said.when.length));

  // What lasts all day stands under the days' names, at most a third of the page of it.
  const least = 100, most = Math.max(least, page.h * 0.36);
  let top = least;
  days.forEach((day, n) => {
    const whole = items(day).filter((item) => item.from === null);
    let y = 67;
    whole.forEach((item, k) => {
      const bare = item.kind === "event", said = bare ? fitWords(item.title, "", wide - gap, 2, size, measure) : words(item, wide - gap, 2), h = 2 * OVER + lines(said) * size.line;
      if (more.at(-1)?.day === day) return;
      if (y + h + (k < whole.length - 1 ? row : 0) > most) {
        more.push({ day, count: whole.length - k, x: at(n), y });
        y += row;
        return;
      }
      boxes.push({ item, look: bare ? "word" : "band", x: snap(at(n)), y: snap(y), w: snap(wide - gap), h, solid: h, words: said, timed: false });
      y += h + 3;
    });
    if (whole.length) top = Math.max(top, y + 6);
  });

  const [first, last] = hours, hour = Math.max(LOWEST_HOUR, (bottom - top) / (last - first)), y = (minutes: number) => top + (minutes / 60 - first) * hour;
  const n = days.indexOf(today), now = n < 0 ? null : { x: at(n), y: y(minute), w: wide - gap };
  // Of three twelves the two at midnight say so.
  for (let h = 0; h <= 24; h += 1) if (!now || Math.abs(y(h * 60) - now.y) > 14)
    labels.push({ key: `hour ${h}`, text: h % 24 ? String((h + 11) % 12 + 1) : "12 am", x: pad(w), y: y(h * 60) - 8, look: "hour", tone: "subtle", timed: true });
  if (now) labels.push({ key: "now", text: clockOf(minute), x: pad(w), y: now.y - 8, look: "hour", tone: "ink", timed: true });
  days.forEach((day, n) => {
    const name = format(day, { weekday: wide < 44 ? "narrow" : "short" }, page.locale);
    labels.push({ key: day, name: `${name} `, text: String(Number(day.slice(8))), x: at(n), y: 46, look: "day", tone: day === today ? "ink" : "subtle", day });
    // A to-do has no length: it is as high as its words.
    const high = (item: Item) => (item.to === null ? 2 * OVER + lines(words(item, wide - gap, 2)) * size.line : row);
    for (const { item, start, end, column, columns } of lanesOf(items(day), hour, high)) {
      const share = (wide - gap) / columns, x = snap(at(n) + column * share), room = snap(share - (columns > 1 ? Math.min(4, gap) : 0)), from = snap(y(start));
      const h = item.to === null ? high(item) : Math.max(row, snap(y(end) - 1) - from), said = words(item, room, Math.max(1, Math.floor((h - 2 * OVER) / size.line)));
      boxes.push({ item, look: "band", x, y: from, w: room, h, solid: item.to === null ? h : Math.min(h, 2 * OVER + lines(said) * size.line), words: said, timed: true });
    }
  });
  // Room under the last hour for a to-do due then.
  // On whole pixels too: a page that scrolled by them has its blocks on whole ones.
  const under = 2 * size.line + 2 * OVER, over = snap(first * hour), low = (last - first) * hour > bottom - top + 1;
  // Where they are not all seen, the page opens on now, or on its first thing.
  const opens = over + (low ? snap(Math.max(0, Math.min(now?.y ?? Infinity, ...boxes.filter((box) => box.timed).map((box) => box.y)) - top - 60)) : 0);
  return {
    view, boxes, labels, cells: [], more, top, room: Math.max(LOWEST_HOUR, bottom - top + under), height: 24 * hour + under, now,
    hours: { shown: [first, last], high: hour, over, opens: Number.isFinite(opens) ? opens : over },
    bare: !days.some((day) => items(day).length),
    spot: (px, py, scrolled = 0) => ({ day: days[clamp(Math.floor((px - left) / wide), 0, days.length - 1)], minute: clamp((first + (py + scrolled - top) / hour) * 60, 0, 1440), whole: py < top - 6 }),
    at: (_, minute) => y(minute),
    rect: (day) => ({ x: at(Math.max(0, days.indexOf(day))), y: 40, w: wide, h: bottom - 30 }),
  };
}

/** The same page with its hours `down` px down: what has a time moves, the rest stays. */
export function stands(sheet: Sheet, down: number): Sheet {
  const by = sheet.hours ? down - sheet.hours.over : 0;
  if (Math.abs(by) < 0.5) return sheet;
  const lift = <T extends { y: number; timed?: boolean }>(one: T): T => (one.timed ? { ...one, y: one.y - by } : one);
  return { ...sheet, boxes: sheet.boxes.map(lift), labels: sheet.labels.map(lift), now: sheet.now && { ...sheet.now, y: sheet.now.y - by }, at: (day, minute) => sheet.at(day, minute) - by };
}
/** The box the hours are seen through, from its upper edge to its lower one; a page without hours scrolls whole. */
export const seenThrough = ({ hours, top, room }: Sheet): [number, number] => (hours ? [top - ACROSS, top + room] : [0, room]);

/** A small day: its date over its hours, a gap under them; a week is never lower than this. */
const DATE_ROW = 22, UNDER = 12, LOWEST_WEEK = 70;
/**
 * The month `day` lies in: its weeks under each other, each the week's page made small, on the hours that page has.
 * Its bands carry no names; words are only for what lasts all day, beside the date it begins on.
 */
export function month(day: string, items: Items, page: Page): Sheet {
  const { w, h, measure, today, minute, ratio } = page, size = type(page.large), line = size.line - 1, small = { name: size.when, when: size.when };
  const snap = (value: number) => Math.round(value * ratio) / ratio;
  const first = `${day.slice(0, 8)}01`, last = addDays(`${addDays(first, 31).slice(0, 8)}01`, -1), start = weekStart(first);
  // The columns are the week's: coming closer, a day only grows downwards.
  const left = pad(w) + (w < NARROW ? 0 : 40), top = 84, rows = Math.floor(daysApart(start, last) / 7) + 1, wide = (w - left - (w < NARROW ? 4 : 16)) / 7;
  const bottom = h - page.foot + 28, tall = Math.max(LOWEST_WEEK, (bottom - top) / Math.max(5, rows)), gap = wide < 80 ? 3 : 8;
  const boxes: Box[] = [], labels: Label[] = [], cells: Sheet["cells"] = [], more: Sheet["more"] = [];
  for (let n = 0; n < 7; n += 1) labels.push({ key: `name ${n}`, text: format(addDays(start, n), { weekday: wide < 44 ? "narrow" : "short" }, page.locale), x: left + n * wide, y: 46, look: "day", tone: "subtle" });
  const hours = Array.from({ length: rows }, (_, row) => hoursInSight(Array.from({ length: 7 }, (_, n) => items(addDays(start, row * 7 + n))).flat()));
  const hourIn = (row: number) => (tall - DATE_ROW - UNDER) / (hours[row][1] - hours[row][0]);
  const at = (one: string, minutes: number) => {
    const row = clamp(Math.floor(daysApart(start, one) / 7), 0, rows - 1);
    return top + row * tall + DATE_ROW + (minutes / 60 - hours[row][0]) * hourIn(row);
  };
  for (let one = first; one <= last; one = addDays(one, 1)) {
    const n = daysApart(start, one), row = Math.floor(n / 7), hour = hourIn(row), x = snap(left + (n % 7) * wide), y = top + row * tall, all = items(one);
    cells.push({ day: one, x, y, w: wide, h: tall });
    labels.push({ key: one, text: String(Number(one.slice(8))), x, y, look: "date", tone: one === today ? "ink" : "subtle", day: one });
    let highest = tall - 4;
    for (const { item, start: from, end, column, columns } of lanesOf(all, hour, () => SMALL_SOLID)) {
      const share = (wide - gap) / columns, head = snap(at(one, from)), h = item.to === null ? SMALL_SOLID : Math.max(4, snap(at(one, end)) - head);
      boxes.push({ item, look: "dots", x: snap(x + column * share), y: head, w: snap(share - (columns > 1 ? Math.min(2, gap) : 0)), h, solid: Math.min(SMALL_SOLID, h), words: { name: [], when: [], beside: false }, timed: true });
      highest = Math.min(highest, head - y);
    }
    // Words for the day a thing begins on, as many lines as there are over the first band; pointing at the day says the rest.
    const begun = all.filter((item) => item.from === null && (item.nth === 0 || one === first)), room = wide - gap - 26;
    let free = Math.max(1, Math.floor((highest - 1) / line)), under = y;
    begun.forEach((item, k) => {
      if (!free || room < 24) return;
      const rest = begun.length - k - 1, said = fitWords(item.title, "", room - (rest && free === 1 ? 22 : 0), rest ? 1 : free, small, measure);
      boxes.push({ item, look: "word", x: x + 26, y: under, w: room, h: said.name.length * line, solid: 0, words: said, timed: true });
      free -= said.name.length;
      if (!free && rest) more.push({ day: one, count: rest, x: x + wide - gap - 18, y: under });
      under += said.name.length * line;
    });
    if (begun.length && room < 24) more.push({ day: one, count: begun.length, x: x + 18, y });
  }
  const height = top + rows * tall, [early, late] = today >= first && today <= last ? hours[Math.floor(daysApart(start, today) / 7)] : [1, 0];
  return {
    view: "month", boxes, labels, cells, more, top: 0, height, room: Math.min(height, bottom + 12), hours: null, bare: false,
    now: minute >= 60 * early && minute <= 60 * late ? { x: left + (daysApart(start, today) % 7) * wide, y: at(today, minute), w: wide - gap } : null,
    at,
    spot: (px, py, scrolled = 0) => {
      const n = clamp(Math.floor((py + scrolled - top) / tall), 0, rows - 1) * 7 + clamp(Math.floor((px - left) / wide), 0, 6);
      return { day: addDays(first, clamp(n - daysApart(start, first), 0, daysApart(first, last))), minute: null, whole: false };
    },
    rect: (one) => ({ x: 0, y: top + Math.floor(clamp(daysApart(start, one), 0, rows * 7 - 1) / 7) * tall, w, h: tall }),
  };
}

/** The year `day` lies in: twelve small months; a day that holds something is brighter. */
export function year(day: string, items: Items, page: Page): Sheet {
  const { w, today } = page, left = pad(w), room = w - left - (w < NARROW ? 4 : 16);
  const across = [4, 3, 2].find((count) => room / count >= 262) ?? 1, wide = room / across, down = 12 / across;
  const top = 54, bottom = page.h - page.foot + 40, high = 205, tall = clamp((bottom - top - high) / Math.max(1, down - 1), 216, 250);
  const start = (n: number) => `${day.slice(0, 4)}-${String(n + 1).padStart(2, "0")}-01`;
  const corner = (n: number) => [left + (n % across) * wide, top + Math.floor(n / across) * tall] as const;
  const labels: Label[] = [];
  for (let n = 0; n < 12; n += 1) {
    const first = start(n), [x, y] = corner(n), before = daysApart(weekStart(first), first);
    labels.push({ key: first.slice(0, 7), text: format(first, { month: "long" }, page.locale), x, y, look: "day", tone: today.startsWith(first.slice(0, 7)) ? "ink" : "subtle", day: first });
    for (let one = first, k = before; one.slice(0, 7) === first.slice(0, 7); one = addDays(one, 1), k += 1)
      labels.push({ key: one, text: String(Number(one.slice(8))), x: x + (k % 7) * 36, y: y + 30 + Math.floor(k / 7) * 31, look: "tiny", tone: one === today ? "ink" : items(one).length ? "muted" : "subtle", day: one });
  }
  const height = top + (down - 1) * tall + high;
  return {
    view: "year", boxes: [], labels, cells: [], more: [], now: null, top: 0, height, room: Math.min(height, bottom), hours: null, bare: false,
    at: () => 0,
    spot: (px, py, scrolled = 0) => {
      const n = clamp(Math.floor((px - left) / wide), 0, across - 1) + across * clamp(Math.floor((py + scrolled - top) / tall), 0, down - 1);
      const first = start(n), [x, y] = corner(n), before = daysApart(weekStart(first), first);
      const k = Math.max(0, Math.floor((py + scrolled - y - 30) / 31)) * 7 + clamp(Math.floor((px - x) / 36), 0, 6);
      return { day: addDays(first, clamp(k - before, 0, daysApart(first, addDays(`${addDays(first, 31).slice(0, 8)}01`, -1)))), minute: null, whole: false };
    },
    rect: (one) => { const [x, y] = corner(Number(one.slice(5, 7)) - 1); return { x: x - 10, y: y - 10, w: wide, h: tall }; },
  };
}

/** `view` around `day`. */
export function sheet(view: SheetView, day: string, items: Items, page: Page, hours?: [number, number]): Sheet {
  if (view === "month") return month(day, items, page);
  if (view === "year") return year(day, items, page);
  const first = weekStart(day);
  return columns(view, view === "day" ? [day] : Array.from({ length: 7 }, (_, n) => addDays(first, n)), items, page, hours);
}
