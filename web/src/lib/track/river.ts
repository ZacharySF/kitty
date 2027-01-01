import { STAGES, type Card } from "./board.ts";

/**
 * Where every application stands in Track's river and how its course runs. Pure geometry, in px of the page under its
 * header; RiverPen draws it. All of it lies on both sides of one line: who gets furthest runs in the middle, and a no lies
 * further out the sooner it came. Two courses never cross, because at each stop all of them stand in that one order and
 * between two stops all of them change over at the same pace; a no only ever goes further out, the outermost first.
 */

/** One application, as far as the river goes: 0 for the field, then the stops. */
export type Trip = {
  id: number;
  /** When it was sent, in days. */
  sent: number;
  reached: number;
  /** A no, or withdrawn: it drops out after the last stop it reached. */
  leaves: boolean;
  /** They never answered: it stands where it got to, dimmer. */
  dim: boolean;
  /** How long the last answer took, in days. */
  took: number;
};
/** Its course from the field, sampled. `leg` says what a piece leads to: a stop, 0 along the field's stream, or `OUT`. */
export type Way = { x: Float32Array; y: Float32Array; /** How far along, in px. */ s: Float32Array; leg: Uint8Array; /** Cells its course reaches to either side. */ wing: Uint8Array };
export const OUT = 4;
export type Place = Trip & {
  x: number;
  y: number;
  way: Way;
  /** When it sets off and how long it is under way, as shares of the time all of them take. */
  starts: number;
  takes: number;
};
/** Who sits where: given back, all that did not change stay as they are. */
export type Memory = { rows: number; columns: number; seats: Map<number, number>; order: { id: number; kind: number; side: 1 | -1 }[] };
export type River = {
  /** Those who left the field come first, the innermost first. */
  places: Place[];
  /** How many cells across a dot is. */
  dot: number;
  /** Where the field and the three stops are. */
  stops: number[];
  memory: Memory;
};

const DAY = 86_400_000;
const rank = (status: string) => STAGES.findIndex((stage) => stage.id === status);
/** What counts is what `pipeline.stage_reach` counts; a skipped stage was passed, and an open one stands where it is now. */
export function tripOf(card: Card, now = Date.now()): Trip {
  const day = (at: string) => Date.parse(at) / DAY, open = rank(card.status), leaves = card.status === "rejected" || card.status === "withdrawn";
  const last = card.moves.map((move) => move.to_status).lastIndexOf(card.status);
  const came = last < 0 ? now / DAY : day(card.moves[last].occurred_at), before = card.moves.at(last < 0 ? -1 : last - 1);
  return {
    id: card.job_id, sent: day(card.applied_at), leaves, dim: card.status === "ghosted",
    reached: open < 0 ? Math.max(0, ...card.moves.map((move) => rank(move.to_status))) : open,
    took: Math.max(0, came - (last === 0 || !before ? day(card.applied_at) : day(before.occurred_at))),
  };
}

const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => (t = clamp(t)) * t * (3 - 2 * t);

/* What follows is in px of the picked drawing, a window of 1536 x 830 whose header takes 60. */
const WIDE = 1536;
/** From the page's top to the river; half the river's height, and how much of it is the field; the most that stays free at the foot. */
const TOP = 70, HALF = 295, FIELD = 224, FOOT = 110;
const STOPS = [200, 650, 980, 1330];
/** The field: its left edge, its rows at most so far apart, its columns so much wider, and the room for them. */
const LEFT = 92, ROW = 64, LEAN = 1.15, ROOM = 115;
/** Its rows begin where they like, as a bank does: a straight edge would be a pole, and the river its flag. */
const BANK = [64, 30, 78, 46, 12, 58, 24, 0, 40, 10, 66, 34, 84, 50, 96];
/** The river swings a little; nothing goes further out than `EDGE` beside that. */
const SWING = 24, EDGE = HALF - SWING;
/** Who drops out after each stop: between which two places he leaves (the longer the no took, the later), how long he takes to
 *  get clear, how far out he runs (the inmost, and each one further), and where he ends. */
const ARMS = [
  { leaves: [290, 600], clear: 320, out: [150, 20], ends: [1040, 1270, 1130, 1350, 980, 1210, 1090], from: 930 },
  { leaves: [710, 900], clear: 250, out: [64, 29], ends: [1300, 1180, 1370], from: 1160 },
  { leaves: [1040, 1100], clear: 150, out: [36, 29], ends: [1260, 1410], from: 1255 },
  { leaves: [1350, 1365], clear: 70, out: [22, 20], ends: [1455], from: 1440 },
];
const LAST = 1505;
/** A no after so many days leaves as late as any. */
const LONG = 36;
/** Steps of each piece of a course. */
const STEPS = { stop: 44, along: 14, out: 44, on: 20 };

/** The size of the page that is the river's, and of a cell of its dots. */
export type Size = { width: number; height: number; cell: number };

/** As many columns as have room, so that the field is a bank and not a line; a handful stand under each other. */
function grid(count: number, room: number, high: number): [rows: number, columns: number] {
  let columns = 1;
  const fits = (more: number) => (more - 1) * LEAN * pitchOf(Math.ceil(count / more), high) <= room;
  if (count > 7) while (columns < count && fits(columns + 1)) columns++;
  return [Math.ceil(count / columns), columns];
}
const pitchOf = (rows: number, high: number) => Math.min(ROW, high / Math.max(1, rows - 1));

/** In the middle the offer, then interviews and who dropped out after one, and so on outwards. */
const kindOf = (trip: Trip) => (3 - trip.reached) * 2 + (trip.leaves ? 1 : 0);

/** `before`: how they stood, so that only those who changed go elsewhere. */
export function layRiver(trips: readonly Trip[], { width, height, cell }: Size, before?: Memory): River {
  const across = width / WIDE, half = Math.max(60, (height - TOP - Math.min(FOOT, height * 0.145)) / 2), down = half / HALF, axis = TOP + half + 3 * down;
  const stops = STOPS.map((x) => x * across), edge = EDGE * down;

  // ---- the field
  const room = Math.max(ROOM * across, 46), high = 2 * FIELD * down, kept = before && before.rows * before.columns >= trips.length && trips.length ? before : undefined;
  const [rows, columns] = kept ? [kept.rows, kept.columns] : grid(trips.length, room, high);
  const row = pitchOf(rows, high), cells = row / cell;
  const dot = Math.max(2, Math.min(Math.round(5 * (cells / 16) ** (cells < 16 ? 0.3 : 0.45)), Math.floor(cells) - 1));
  /** Two dots this far apart do not touch; beside each other at a stop they stand at `lane`. */
  const apart = (dot + 1) * cell, lane = (dot + 2) * cell;
  const column = columns > 1 ? Math.min(LEAN * row, Math.max(apart, room / (columns - 1))) : 0;
  const swing = (x: number) => SWING * down * Math.sin(((x / across - 230) / 1150) * Math.PI * 2) * smooth((x / across - 230) / 250);
  const seatX = (seat: number) => {
    const r = seat % rows;
    return LEFT * across + BANK[(r + 4 * Math.floor(r / BANK.length)) % BANK.length] * Math.min(1, across) + Math.floor(seat / rows) * column;
  };
  const seatY = (seat: number) => ((seat % rows) - (rows - 1) / 2) * row;
  /** From the left, and in each column its ends first: so the free seats round the bank, and who leaves has nobody before him. */
  const order = Array.from({ length: rows * columns }, (_, seat) => seat)
    .sort((a, b) => Math.floor(a / rows) - Math.floor(b / rows) || Math.abs(seatY(b)) - Math.abs(seatY(a)) || a - b);

  const waits = trips.filter((trip) => !trip.reached && !trip.leaves).sort((a, b) => a.sent - b.sent || a.id - b.id);
  const seats = new Map<number, number>();
  for (const trip of waits) if (kept?.seats.has(trip.id)) seats.set(trip.id, kept.seats.get(trip.id)!);
  const taken = new Set(seats.values());
  const free = order.filter((seat) => !taken.has(seat)), come = waits.filter((trip) => !seats.has(trip.id));
  // At first the corners stay empty; later a hole is filled from the left.
  const theirs = free.splice(kept ? 0 : rows * columns - trips.length, come.length).sort((a, b) => a - b);
  come.forEach((trip, n) => seats.set(trip.id, theirs[n]));

  // ---- the order from the middle outwards
  const byId = new Map(trips.map((trip) => [trip.id, trip])), moving = trips.filter((trip) => trip.reached || trip.leaves);
  const stood = (kept?.order ?? []).filter(({ id, kind }) => { const trip = byId.get(id); return trip && (trip.reached || trip.leaves) && kindOf(trip) === kind; });
  const known = new Set(stood.map(({ id }) => id));
  const fresh = moving.filter((trip) => !known.has(trip.id)).sort((a, b) => kindOf(a) - kindOf(b) || b.took - a.took || a.sent - b.sent || a.id - b.id);
  const line = [...stood];
  for (const trip of fresh) {
    const kind = kindOf(trip), last = line.filter((one) => one.kind <= kind).length, over = line.reduce((sum, one) => sum + one.side, 0);
    // Both sides have as many: at first in turn, then wherever there are fewer.
    const side = stood.length ? (over > 0 ? -1 : 1) : (line.length < 4 ? line.length % 3 : line.length % 2) ? -1 : 1;
    line.splice(last, 0, { id: trip.id, kind, side });
  }
  const sides = ([-1, 1] as const).map((side) => line.filter((one) => one.side === side).map(({ id }) => byId.get(id)!));
  const all = [...[...sides[0]].reverse(), ...sides[1]];
  const starts = new Map<number, number>();
  free.slice(-all.length || free.length).sort((a, b) => (a % rows) - (b % rows) || a - b).forEach((seat, n) => starts.set(all[n].id, seat));

  // ---- where each of them runs at each stop, from the middle
  const from = Math.max(0, ...[...starts.values()].map(seatX)), marks = [from, ...stops.slice(1)];
  const lanes: Map<number, number>[] = [new Map(all.map((trip) => [trip.id, seatY(starts.get(trip.id)!)]))];
  const drops = all.filter((trip) => trip.leaves).length;
  /** How far the outermost lane of each stop is from the middle. */
  const outer = [0];
  /** Where the lanes of a stop lie closer than dots, those who stay stand one behind the other: so many px before it. */
  const behind = new Map<number, number>();
  for (let stop = 1; stop < 4; stop++) {
    const here = all.filter((trip) => trip.reached >= stop), at = new Map<number, number>();
    // Who drops out needs room outside of them.
    const pitch = Math.min(lane, (2 * edge * Math.max(0.5, here.length / (here.length + drops))) / Math.max(1, here.length - 1));
    outer[stop] = (Math.max(0, here.length - 1) / 2) * pitch;
    const rear: number[] = [];
    here.forEach((trip, n) => {
      const y = n * pitch - outer[stop];
      at.set(trip.id, y);
      if (trip.reached > stop || trip.leaves) return;
      let depth = 0;
      while (y - rear[depth] < apart) depth++;
      rear[depth] = y;
      behind.set(trip.id, depth * apart);
    });
    sides.forEach((list, n) => {
      const side = n ? 1 : -1, gone = list.filter((trip) => trip.leaves && trip.reached < stop), close = Math.min(3, (edge * 0.2) / Math.max(1, gone.length));
      let next = here.length ? outer[stop] + lane : lane / 2;
      for (const trip of gone) {
        const out = Math.max(0.92 * side * lanes[stop - 1].get(trip.id)!, next);
        at.set(trip.id, side * out);
        next = out + close;
      }
    });
    lanes.push(at);
  }
  const base = (id: number, x: number) => {
    let n = 0;
    while (n < 3 && x > marks[n + 1]) n++;
    const here = lanes[n].get(id)!, there = lanes[Math.min(3, n + 1)].get(id);
    return n === 3 || there === undefined ? here : lerp(here, there, smooth((x - marks[n]) / (marks[n + 1] - marks[n])));
  };

  // ---- the courses
  const places: Place[] = [], ends: { x: number; y: number }[] = [];
  const freeAt = (x: number, y: number) => ends.every((end) => Math.abs(end.x - x) >= apart || Math.abs(end.y - y) >= apart);
  const put = (trip: Trip, way: Way) => {
    const x = way.x.at(-1)!, y = way.y.at(-1)!;
    places.push({ ...trip, x, y, way, starts: 0, takes: 1 });
    ends.push({ x, y });
  };
  const trace = ({ id, reached, leaves }: Trip, legs: { to: number; leg: number; steps: number }[], y: (x: number) => number): Way => {
    const length = legs.reduce((sum, { steps }) => sum + steps, 1), way: Way = { x: new Float32Array(length), y: new Float32Array(length), s: new Float32Array(length), leg: new Uint8Array(length), wing: new Uint8Array(length) };
    // Who goes one step alone has a thin one; the others' are as wide as a row where they leave the field, and as a lane from there on.
    const thin = Math.round(dot * 0.4), one = reached + (leaves ? 1 : 0) === 1;
    let x = seatX(starts.get(id)!), n = 0;
    const add = (at: number, leg: number) => {
      way.x[n] = at;
      way.y[n] = axis + y(at) + swing(at);
      way.leg[n] = leg;
      way.wing[n] = one || leg === OUT ? thin : Math.round(lerp(Math.min(row / 2, 24), lane / 2, clamp((at / across - 240) / 300)) / cell);
      if (n) way.s[n] = way.s[n - 1] + Math.hypot(at - way.x[n - 1], way.y[n] - way.y[n - 1]);
      n++;
    };
    add(x, 0);
    for (const { to, leg, steps } of legs) {
      for (let step = 1; step <= steps; step++) add(lerp(x, to, step / steps), leg);
      x = to;
    }
    return way;
  };
  const passed = (trip: Trip) => Array.from({ length: trip.reached }, (_, n) => ({ to: stops[n + 1] - (n + 1 === trip.reached ? behind.get(trip.id) ?? 0 : 0), leg: n + 1, steps: STEPS.stop }));
  for (const trip of all) if (!trip.leaves) put(trip, trace(trip, passed(trip), (x) => base(trip.id, x)));
  sides.forEach((list, n) => {
    const side = n ? 1 : -1, gone = list.filter((trip) => trip.leaves), many = Math.max(1, gone.length - 1), count = [0, 0, 0, 0];
    const inner = Math.max(...outer) + lane, step = Math.min(20 * down, (edge - inner) / many);
    let far = -Infinity, leaves = Infinity;
    gone.forEach((trip, n) => {
      const arm = ARMS[trip.reached], k = count[trip.reached]++;
      const wish = Math.min((arm.out[0] + k * arm.out[1]) * down, edge - (gone.length - 1 - n) * step);
      far = Math.max(wish, far + Math.min(1, step), ...lanes.map((at) => side * at.get(trip.id)!));
      const begin = Math.max(arm.leaves[0] * across, from + 6), y = side * far;
      leaves = Math.min(leaves, lerp(begin, Math.max(begin, arm.leaves[1] * across), clamp(trip.took / LONG)));
      const off = leaves, clear = off + arm.clear * across, first = Math.max(arm.from * across, clear);
      // Its own end, or the next one where no dot lies yet; then any place.
      const spare = Math.floor((LAST * across - first) / apart) + 1, tries = [...arm.ends.keys()].map((n) => arm.ends[(k + n) % arm.ends.length] * across)
        .concat(Array.from({ length: spare }, (_, n) => first + ((k * 3 + n) % spare) * apart));
      const to = tries.find((x) => x >= first && freeAt(x, axis + y + swing(x))) ?? tries[0];
      put(trip, trace(trip, [...passed(trip), { to: off, leg: trip.reached, steps: STEPS.along }, { to: clear, leg: OUT, steps: STEPS.out }, { to, leg: OUT, steps: STEPS.on }],
        (x) => lerp(base(trip.id, x), y, smooth((x - off) / (clear - off)))));
    });
  });
  const rankIn = new Map(line.map(({ id }, n) => [id, n]));
  places.sort((a, b) => rankIn.get(a.id)! - rankIn.get(b.id)!);
  for (const trip of waits) {
    const seat = seats.get(trip.id)!, x = seatX(seat);
    put(trip, { x: new Float32Array([x]), y: new Float32Array([axis + seatY(seat) + swing(x)]), s: new Float32Array(1), leg: new Uint8Array(1), wing: new Uint8Array(1) });
  }

  // ---- when each of them sets off: the first with the first letter that was sent
  const sent = trips.map((trip) => trip.sent), first = Math.min(...sent), span = Math.max(1, Math.max(...sent) - first), longest = Math.max(1, ...places.map(({ way }) => way.s.at(-1)!));
  for (const place of places) {
    place.starts = 0.3 * ((place.sent - first) / span);
    place.takes = 0.4 + 0.3 * (place.way.s.at(-1)! / longest);
  }
  return { places, dot, stops, memory: { rows, columns, seats, order: line } };
}

/** Where one is that has gone `s` px of its way, and the piece it is on. */
export function spotAt({ x, y, s }: Way, gone: number): { x: number; y: number; n: number } {
  let n = s.findIndex((at) => at >= gone);
  if (n < 0) n = s.length - 1;
  if (!n) return { x: x[0], y: y[0], n: 0 };
  const t = (gone - s[n - 1]) / (s[n] - s[n - 1] || 1);
  return { x: lerp(x[n - 1], x[n], Math.min(1, t)), y: lerp(y[n - 1], y[n], Math.min(1, t)), n };
}
/** Slow at both ends. */
export const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
/** How many px of its way it has gone after the share `time` of the time all of them take. */
export const goneAt = ({ way, starts, takes }: Place, time: number) => ease(clamp((time - starts) / takes)) * way.s.at(-1)!;
/** Between the course it had and the one it has; both have the same pieces. */
export function mixWays(a: Way, b: Way, t: number): Way {
  const mix = (from: Float32Array, to: Float32Array) => to.map((value, n) => lerp(from[n], value, t));
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), s: mix(a.s, b.s), leg: b.leg, wing: b.wing };
}
/** It has come as far as `stop`. */
export const hasPassed = ({ way, reached }: Place, stop: number, gone: number) =>
  !stop || (reached >= stop && gone >= way.s[STEPS.stop * stop] - 4);

/** The cells of a dot `across` cells wide, from its middle: the first so many of them, so that it opens and shuts from its edge. */
export function cellsOf(across: number): [x: number, y: number][] {
  const middle = (across - 1) / 2, cells: [number, number, number][] = [];
  for (let y = 0; y < across; y++) for (let x = 0; x < across; x++) {
    if ((x - middle) ** 2 + (y - middle) ** 2 > (across / 2) ** 2 * 0.95) continue;
    // A little less than round, so that one that closes never stands there as a square.
    cells.push([x, y, Math.abs(x - middle) ** 1.6 + Math.abs(y - middle) ** 1.6 + ((x * 2 + y * 3) % 5) * 0.15]);
  }
  return cells.sort((a, b) => a[2] - b[2]).map(([x, y]) => [x, y]);
}
