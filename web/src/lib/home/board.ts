/** Home's board: 48 columns across and rows of 20 px. A card stands where it was put, and never on top of another. */
export const COLUMNS = 48;
export const ROW = 20;
export type Size = { w: number; h: number };
export type Place = Size & { x: number; y: number };
export type Item = Place & { id: string };
/** A place as the settings keep it: column, row, columns wide, rows tall. */
export type Saved = Record<string, number[]>;

/** How far, in rows, a dragged card slides to fit beside others, and how far others slide to make room for it. */
const SNUG = 6;
const REACH = 24;
/** A column is about this many rows wide on a full window. */
export const WIDE = 1.3;

export const meets = (a: Place, b: Place) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const clear = (place: Place, items: readonly Place[]) => !items.some((item) => meets(place, item));
const within = <T extends Place>(place: T): T => ({ ...place, x: Math.max(0, Math.min(place.x, COLUMNS - place.w)), y: Math.max(0, place.y) });

/** The first free place from the top left. */
function first(size: Size, items: readonly Place[]): Place {
  const rows = [0, ...items.map((item) => item.y + item.h)].sort((a, b) => a - b);
  const columns = [0, ...items.map((item) => item.x + item.w)].filter((x) => x + size.w <= COLUMNS).sort((a, b) => a - b);
  for (const y of rows) for (const x of columns) if (clear({ x, y, ...size }, items)) return { x, y, ...size };
  return { x: 0, y: rows.at(-1)!, ...size };
}

/** The free place nearest to this one, none if it is further than `reach`. It always touches a card or a column of the wish. */
function nearest<T extends Place>(wish: T, items: readonly Place[], reach: number): T | null {
  const columns = [wish.x, ...items.flatMap((item) => [item.x - wish.w, item.x + item.w])].filter((x) => x >= 0 && x + wish.w <= COLUMNS);
  const rows = [wish.y, ...items.flatMap((item) => [item.y - wish.h, item.y + item.h])].filter((y) => y >= 0);
  let best: T | null = null;
  let least = reach;
  for (const x of columns)
    for (const y of rows) {
      const far = Math.hypot((x - wish.x) * WIDE, y - wish.y);
      if ((best ? far < least : far <= least) && clear({ ...wish, x, y }, items)) [best, least] = [{ ...wish, x, y }, far];
    }
  return best;
}

/** The free place nearest to (x, y), however far; nothing moves for it. */
export const free = (items: readonly Place[], size: Size, at: { x: number; y: number }): Place => nearest(within({ ...size, ...at }), items, Infinity)!;

/** Where a picture let go with its middle at (x, y) stands: near there, no larger than `size` and than there is room for. */
export function fit(items: readonly Place[], size: Size, at: { x: number; y: number }): Place {
  const around = ({ w, h }: Size) => within({ x: Math.round(at.x - w / 2), y: Math.round(at.y - h / 2), w, h });
  for (let w = size.w; w >= Math.min(4, size.w); w -= 1) {
    const place = nearest(around({ w, h: Math.max(3, Math.round((size.h * w) / size.w)) }), items, SNUG);
    if (place) return place;
  }
  return nearest(around(size), items, Infinity)!;
}

/** `held` stays; each card under it goes to the nearest room, or, when one finds none, they and what follows go down. */
function makeWay(others: readonly Item[], held: Item): Item[] {
  const still = others.filter((item) => !meets(item, held));
  const set: Item[] = [held, ...still];
  for (const item of order(others.filter((other) => meets(other, held)))) {
    const room = nearest(item, set, REACH);
    if (!room) return goDown(others, held);
    set.push(room);
  }
  return set;
}
function goDown(others: readonly Item[], held: Item): Item[] {
  const set = [held];
  for (const item of [...others].sort((a, b) => a.y - b.y || a.x - b.x)) {
    let place = item;
    for (let hit; (hit = set.find((other) => meets(place, other))); ) place = { ...item, y: hit.y + hit.h };
    set.push(place);
  }
  return set;
}
const inOrderOf = (items: readonly Item[], set: readonly Item[]) => items.map((item) => set.find((other) => other.id === item.id)!);

/** Every card in its place: the saved one, or the first that is free. */
export function arrange(ids: readonly string[], saved: Readonly<Saved>, size: (id: string) => Size): Item[] {
  const set: Item[] = [];
  const loose: (Size & { id: string })[] = [];
  for (const id of ids) {
    const [x, y, w, h] = saved[id] ?? [];
    const whole = [x, y, w, h].every((value) => Number.isInteger(value) && value >= 0) && w > 0 && h > 0;
    const place = whole ? within({ id, x, y, w: Math.min(w, COLUMNS), h }) : null;
    if (place && clear(place, set)) set.push(place);
    else loose.push({ id, ...(place ? { w: place.w, h: place.h } : size(id)) });
  }
  for (const { id, w, h } of loose) set.push({ id, ...first({ w, h }, set) });
  return ids.map((id) => set.find((item) => item.id === id)!);
}

/** The two cards in each other's place, by their top left; null when the smaller place cannot hold the other. */
function trade(items: readonly Item[], one: Item, other: Item): Item[] | null {
  const rest = items.filter((item) => item !== one && item !== other);
  const here = { ...one, x: other.x, y: other.y };
  const there = { ...other, x: one.x, y: one.y };
  const fits = other.w <= one.w && other.h <= one.h && here.x + here.w <= COLUMNS && clear(here, [...rest, there]) && clear(there, rest);
  return fits ? inOrderOf(items, [...rest, here, there]) : null;
}

/**
 * A card dragged to (x, y). Over the middle of a card that fits where it came from, the two change places; barely over
 * an edge, it slides back beside that card; otherwise it takes the place and the others make way.
 */
export function move(items: readonly Item[], id: string, to: { x: number; y: number }): Item[] {
  const from = items.find((item) => item.id === id)!;
  const others = items.filter((item) => item !== from);
  const wish = within({ ...from, ...to });
  const middle = { x: wish.x + wish.w / 2, y: wish.y + wish.h / 2 };
  const under = others.find((item) => middle.x >= item.x && middle.x < item.x + item.w && middle.y >= item.y && middle.y < item.y + item.h);
  const traded = under && trade(items, from, under);
  if (traded) return traded;
  const beside = nearest(wish, others, SNUG);
  return inOrderOf(items, beside ? [...others, beside] : makeWay(others, wish));
}

/** An arrow key: a step that way where there is room, into the place of the card that stands there where there is none. */
export function step(items: readonly Item[], id: string, x: number, y: number): Item[] {
  const from = items.find((item) => item.id === id)!;
  const others = items.filter((item) => item !== from);
  const wish = within({ ...from, x: from.x + x, y: from.y + y });
  const hit = others.find((item) => meets(item, wish));
  if (!hit) return inOrderOf(items, [...others, wish]);
  return trade(items, from, hit) ?? inOrderOf(items, makeWay(others, within({ ...from, ...(x ? { x: hit.x } : { y: hit.y }) })));
}

/** A card pulled by its corner to another size; its top left stays. */
export function grow(items: readonly Item[], id: string, size: Size, least: Size): Item[] {
  const from = items.find((item) => item.id === id)!;
  const room = COLUMNS - from.x;
  const held = { ...from, w: Math.max(Math.min(least.w, room), Math.min(size.w, room)), h: Math.max(least.h, size.h) };
  return inOrderOf(items, makeWay(items.filter((item) => item !== from), held));
}

/** The cards as they are read: from the top left, those that start beside each other as one row. */
export function order<T extends Place>(items: readonly T[]): T[] {
  let left = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const read: T[] = [];
  while (left.length) {
    const end = left[0].y + left[0].h / 2;
    read.push(...left.filter((item) => item.y < end).sort((a, b) => a.x - b.x));
    left = left.filter((item) => item.y >= end);
  }
  return read;
}
export const saved = (items: readonly Item[]): Saved => Object.fromEntries(items.map(({ id, x, y, w, h }) => [id, [x, y, w, h]]));
