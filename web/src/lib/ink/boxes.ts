/**
 * A box drawn around a formula, told from every other rectangle: a block in a sketch, a frame in a circuit, a table, a word
 * that is boxed to stand out. Nothing is read: what counts is the shape of the frame, what was there before it, and the marks
 * only a formula has (an equals sign, a fraction, a root, a plus between two signs).
 */
import { isStroke, type Bounds, type CanvasElement } from "../notesCanvas.ts";
import { far, fractionAt, heightOf, isLevel, isRoot, isStraight, isUpright, lengthOf, lineOnPage, markOf, median, type Mark, type Room } from "./marks.ts";
import type { XY } from "./shapes.ts";

/** The line with a point every `step` at least, so that a quick stroke counts as much as a slow one. */
function evenly(line: XY[], step: number): XY[] {
  const out: XY[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]], n = Math.ceil(far(a, b) / step);
    for (let j = 1; j <= n; j++) out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
  }
  return out;
}

/** The smallest box, in screen pixels: anything smaller is a sign. */
const LEAST = { w: 50, h: 28 };
/** The straight box that strokes drawn one after the other make together, or null. `fine`: a screen pixel in the page's units. */
export function boxIn(lines: XY[][], fine: number): Bounds | null {
  const rough = markOf(lines.flat()), side = Math.min(rough.w, rough.h);
  if (rough.w < LEAST.w * fine || rough.h < LEAST.h * fine) return null;
  const step = side / 24, points = lines.flatMap((line) => evenly(line, step)), long = lines.reduce((all, line) => all + lengthOf(line), 0), round = 2 * (rough.w + rough.h);
  // Once around, and a little more where it began.
  if (long < 0.8 * round || long > 1.5 * round) return null;
  // Drawn a little askew: turned until it stands as level as it can.
  let best: { off: number; at: Room; line: XY[] } | null = null;
  for (let turn = -0.12; turn <= 0.121; turn += 0.02) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)], line = points.map(([x, y]): XY => [rough.cx + (x - rough.cx) * c - (y - rough.cy) * s, rough.cy + (x - rough.cx) * s + (y - rough.cy) * c]);
    const at = sidesOf(line), off = line.reduce((all, p) => all + away(p, at), 0) / line.length;
    if (!best || off < best.off) best = { off, at, line };
  }
  const { off, at, line } = best!, [w, h] = [at.r - at.l, at.b - at.t];
  if (off > 0.06 * side || w < LEAST.w * fine || h < LEAST.h * fine) return null;
  // It goes to all four corners, which a loop does not, and along all four sides.
  const corners = ([[at.l, at.t], [at.r, at.t], [at.r, at.b], [at.l, at.b]] as XY[]).map((corner) => Math.min(...line.map((p) => far(p, corner)))).sort((a, b) => a - b);
  if ((corners[0] + corners[1] + corners[2]) / 3 > 0.17 * side || corners[3] > 0.4 * side) return null;
  const covers = (on: (p: XY) => number, along: 0 | 1, from: number, to: number) => {
    const parts = new Set<number>();
    for (const p of line) if (Math.abs(on(p)) < 0.2 * side) parts.add(Math.floor(((p[along] - from) / (to - from)) * 12));
    return [...parts].filter((part) => part >= 0 && part < 12).length >= 9;
  };
  if (!covers((p) => p[1] - at.t, 0, at.l, at.r) || !covers((p) => p[1] - at.b, 0, at.l, at.r) || !covers((p) => p[0] - at.l, 1, at.t, at.b) || !covers((p) => p[0] - at.r, 1, at.t, at.b)) return null;
  return { x: at.l, y: at.t, w, h };
}
/** Where most of each side runs: an end that shoots over its corner moves none of them. */
function sidesOf(line: XY[]): Room {
  const { l, t, r, b, w, h } = markOf(line), near = Math.min(w, h) * 0.25;
  const middle = (axis: 0 | 1, edge: number) => median(line.map((p) => p[axis]).filter((value) => Math.abs(value - edge) < near));
  return { l: middle(0, l), t: middle(1, t), r: middle(0, r), b: middle(1, b) };
}
const away = ([x, y]: XY, { l, t, r, b }: Room) => {
  const [dx, dy] = [Math.max(l - x, 0, x - r), Math.max(t - y, 0, y - b)];
  return dx || dy ? Math.hypot(dx, dy) : Math.min(x - l, r - x, y - t, b - y);
};

/** How much of a stroke lies in the box, 0…1. */
const share = (box: Bounds, line: XY[]) => line.filter(([x, y]) => x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h).length / Math.max(1, line.length);
/** Whether the box holds an element: most of it lies inside. */
export function holds(box: Bounds, e: CanvasElement): boolean {
  if (e.kind === "box" || e.x > box.x + box.w || e.y > box.y + box.h || e.x + e.w < box.x || e.y + e.h < box.y) return false;
  if (isStroke(e)) return share(box, lineOnPage(e)) > 0.6;
  const w = Math.min(e.x + e.w, box.x + box.w) - Math.max(e.x, box.x), h = Math.min(e.y + e.h, box.y + box.h) - Math.max(e.y, box.y);
  return w * h > 0.6 * e.w * e.h;
}
/** What a box holds of a page. It is worked out, not kept: what is written into it later belongs to it, too. */
export const held = (box: Bounds, elements: readonly CanvasElement[]) => elements.filter((e) => holds(box, e));

/** Why a rectangle holds no formula, or that it does. */
export type Verdict = "formula" | "empty" | "drawing" | "attached" | "table" | "roomy" | "long" | "words";
/** `inside`: what the rectangle holds; `around`: everything else on the page but the rectangle itself. */
export function verdict(box: Bounds, inside: readonly CanvasElement[], around: readonly CanvasElement[]): Verdict {
  if (inside.some((e) => !isStroke(e) && e.kind !== "text")) return "drawing";
  const marks = inside.filter((e) => e.kind === "pen").map((e) => markOf(lineOnPage(e)));
  if (marks.length < 3) return "empty";
  const all = markOf(marks.flatMap((mark) => mark.line)), side = Math.min(box.w, box.h), slack = Math.max(4, 0.04 * side);
  const touches = around.filter((e) => isStroke(e) && e.kind === "pen" && e.x < box.x + box.w + 3 * slack && e.y < box.y + box.h + 3 * slack && e.x + e.w > box.x - 3 * slack && e.y + e.h > box.y - 3 * slack);
  // A force, a wire, an arrow: a straight line that ends at the frame or goes through it.
  if (touches.some((e) => meets(box, markOf(lineOnPage(e)), 0.18 * side, 2 * slack))) return "attached";
  if (around.some((e) => ["line", "arrow", "connector"].includes(e.kind) && [e.points?.[0], e.points?.[1]].some((p) => p && Math.abs(away([p[0] + e.x, p[1] + e.y], { l: box.x, t: box.y, r: box.x + box.w, b: box.y + box.h })) < 2 * slack))) return "attached";
  // Lines from side to side divide a table.
  const level = marks.filter((mark) => isLevel(mark)), upright = marks.filter((mark) => isUpright(mark));
  if (level.some((mark) => mark.l - box.x < Math.max(3, 0.02 * box.w) && box.x + box.w - mark.r < Math.max(3, 0.02 * box.w))) return "table";
  if (upright.some((mark) => mark.t - box.y < Math.max(3, 0.02 * box.h) && box.y + box.h - mark.b < Math.max(3, 0.02 * box.h))) return "table";
  if (all.w < 0.45 * box.w || all.h < 0.28 * box.h) return "roomy";
  const tall = heightOf(marks);
  if (rowsOf(marks, tall) > 6 || marks.length > 260) return "long";
  if (sketched(marks, all, level, upright, tall)) return "drawing";
  const others = (own: Mark[]) => marks.filter((mark) => !own.includes(mark));
  if (columned(marks, all, tall)) return "table";
  return signed(marks, tall, others, level, upright) ? "formula" : "words";
}
/** The marks only a formula has. */
const signed = (marks: Mark[], tall: number, others: (own: Mark[]) => Mark[], level = marks.filter(isLevel), upright = marks.filter(isUpright)) =>
  equals(marks, tall, others) || level.some((bar) => fractionAt(bar, marks, tall)) || roots(marks, tall) || pluses(level, upright, marks, tall);
/** Whether a line looks like a formula. */
export const isFormula = (marks: Mark[]) => !!signed(marks, heightOf(marks), (own) => marks.filter((mark) => !own.includes(mark)));

/** Whether a straight line of at least `least` ends at the box from outside, or leads into it. */
function meets(box: Bounds, mark: Mark, least: number, slack: number): boolean {
  if (Math.hypot(mark.w, mark.h) < Math.max(least, 18) || !isStraight(mark)) return false;
  const at = { l: box.x, t: box.y, r: box.x + box.w, b: box.y + box.h }, [a, z] = [mark.line[0], mark.line[mark.line.length - 1]], out = (p: XY) => p[0] < at.l || p[0] > at.r || p[1] < at.t || p[1] > at.b;
  if (out(a) !== out(z)) return true;
  // Beside the box and along it is a neighbour, not a wire: it has to come from away.
  const [near, other] = away(a, at) < away(z, at) ? [a, z] : [z, a];
  return away(near, at) < slack && away(other, at) > 0.8 * far(a, z);
}
/** Lines of writing, one above the other, with room between them. */
function rowsOf(marks: Mark[], tall: number): number {
  let rows = 0, end = -Infinity;
  for (const { t, b } of [...marks].sort((p, q) => p.t - q.t)) { if (t > end + 0.12 * tall) rows++; end = Math.max(end, b); }
  return rows;
}
/** One stroke that runs through all of it, or long lines that meet at a corner: axes, a loop of wire, a curve. */
function sketched(marks: Mark[], all: Mark, level: Mark[], upright: Mark[], tall: number): boolean {
  if (marks.some((mark) => mark.w > 0.6 * all.w && mark.h > 0.5 * all.h && mark.w > 2.5 * tall && !isRoot(mark, tall))) return true;
  return level.some((flat) => flat.w > 0.4 * all.w && flat.w > 2 * tall && upright.some((post) => post.h > 0.5 * all.h && post.h > 1.4 * tall &&
    post.l > flat.l - 0.15 * tall && post.r < flat.r + 0.15 * tall && post.t < flat.cy + 0.15 * tall && post.b > flat.cy - 0.15 * tall));
}
/** Three rows or more whose signs stand in columns, with nothing that goes from the first to the last: cells without their lines. */
function columned(marks: Mark[], all: Mark, tall: number): boolean {
  if (rowsOf(marks, tall) < 3 || marks.some((mark) => mark.h > 0.8 * all.h || (isLevel(mark) && mark.w > 0.5 * all.w))) return false;
  let end = -Infinity, columns = 0;
  for (const { l, r } of [...marks].sort((p, q) => p.l - q.l)) { if (l > end + 0.9 * tall) columns++; end = Math.max(end, r); }
  return columns >= 2;
}
const beside = (mark: Mark, t: number, b: number, tall: number) => mark.t < b + 0.8 * tall && mark.b > t - 0.8 * tall && mark.h > 0.3 * tall;
/** Two short level strokes one over the other, touched by nothing (the bars of an E are), with a sign on either side. */
function equals(marks: Mark[], tall: number, others: (own: Mark[]) => Mark[]): boolean {
  const bars = marks.filter((mark) => mark.w < 2.4 * tall && mark.h < 0.4 * tall && (mark.w > 1.8 * mark.h || mark.w < 0.3 * tall));
  return bars.some((a) => bars.some((b) => {
    const gap = b.cy - a.cy, wide = Math.max(a.w, b.w), shared = Math.min(a.r, b.r) - Math.max(a.l, b.l);
    if (a === b || gap < 0.08 * tall || gap > 0.9 * tall || wide < 0.15 * tall || shared < 0.5 * Math.min(a.w, b.w) || Math.min(a.w, b.w) < 0.2 * wide) return false;
    const rest = others([a, b]), near = 0.07 * tall + 1;
    if (rest.some((mark) => mark.l < Math.max(a.r, b.r) + near && mark.r > Math.min(a.l, b.l) - near && mark.t < b.b + near && mark.b > a.t - near && mark.line.some((p) => [a, b].some((bar) => bar.line.some((q) => far(p, q) < near))))) return false;
    // Nothing else stands over or under it as over the bars of a table.
    return rest.some((mark) => mark.cx < Math.min(a.l, b.l) && beside(mark, a.t, b.b, tall)) && rest.some((mark) => mark.cx > Math.max(a.r, b.r) && beside(mark, a.t, b.b, tall));
  }));
}
const roots = (marks: Mark[], tall: number) => marks.some((root) => isRoot(root, tall) && marks.some((mark) => mark !== root && mark.cx > root.l + 0.25 * root.w && mark.cx < root.r && mark.cy > root.t && mark.cy < root.b + 0.4 * tall));
/** Two lines that cross in their middles, with a sign on either side. A t is crossed near its top and is taller than broad. */
function pluses(level: Mark[], upright: Mark[], marks: Mark[], tall: number): boolean {
  return level.some((flat) => upright.some((post) => flat.w > 0.25 * tall && post.h / flat.w > 0.6 && post.h / flat.w < 1.45 &&
    Math.abs(flat.cx - post.cx) < 0.2 * flat.w && Math.abs(flat.cy - post.cy) < 0.18 * post.h &&
    marks.some((mark) => mark.r < flat.l + 0.1 * tall && beside(mark, post.t, post.b, tall)) && marks.some((mark) => mark.l > flat.r - 0.1 * tall && beside(mark, post.t, post.b, tall))));
}

/** The most strokes a box is drawn in, and the longest from the beginning of one to that of the next, in ms. */
const STROKES = 4, PAUSE = 6000;
/**
 * The box around a formula that ends with the last stroke of the page: where it stands and the strokes that drew it, or null
 * where that stroke made none. `elements`: all of the page that can be seen.
 */
export function boxed(elements: readonly CanvasElement[], fine: number): { box: Bounds; drawn: CanvasElement[] } | null {
  const drawn: CanvasElement[] = [];
  for (let i = elements.length - 1; i >= 0 && drawn.length < STROKES; i--) {
    const e = elements[i], after = drawn[0];
    if (e.kind !== "pen" || (after && (e.at === undefined || after.at === undefined || after.at - e.at > PAUSE))) return null;
    drawn.unshift(e);
    const box = boxIn(drawn.map(lineOnPage), fine);
    if (!box) continue;
    const rest = elements.slice(0, i), inside = held(box, rest), known = new Set(inside);
    if (verdict(box, inside, rest.filter((one) => !known.has(one))) !== "formula") return null;
    // A frame around a frame that is on the sheet already is an ornament.
    return rest.some((one) => one.kind === "box" && holdsSame(box, one)) ? null : { box, drawn };
  }
  return null;
}
const holdsSame = (a: Bounds, b: Bounds) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
