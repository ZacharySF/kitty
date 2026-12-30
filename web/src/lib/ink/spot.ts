/**
 * What of a page he asks about: what a loop holds that he drew around it and then held still, or what lies under a point. Told
 * from strokes and from what was read of them; nobody is asked here.
 */
import { bounds, hit, insidePolygon, pointsOf, isStroke, type Bounds, type CanvasElement, type Point } from "../notesCanvas.ts";
import { held } from "./boxes.ts";
import { parsed, type Part } from "./formula.ts";
import type { Shown } from "./hand.svelte.ts";
import { marksOf, wordsOf } from "./lines.ts";
import { far, lengthOf, markOf, type Room } from "./marks.ts";
import { placesOf, strokesAt, type Placed } from "./places.ts";
import type { Unsure } from "./read.ts";
import { shapeIn, type XY } from "./shapes.ts";
import type { Slide } from "./slides.ts";

/** A formula in the spot: its signs, where each of its strokes belongs, and what is still open in it. */
export type Asked = { parts: Part[]; tex: string; placed: Placed[]; unsure: Unsure[]; line: Shown };
export type Spot = {
  /** Where it is on the page. */
  room: Room;
  elements: CanvasElement[];
  /** The part of a slide under it. */
  slide: { of: Slide; part: Bounds } | null;
  /** What was read of it, '' where nothing was. */
  reading: string;
  formula: Asked | null;
};

const roomOf = ({ x, y, w, h }: Bounds): Room => ({ l: x, t: y, r: x + w, b: y + h });
/** Whether a stroke comes back to where it began and holds some room. `fine`: a screen pixel in the page's units. */
export function closes(line: readonly XY[], fine: number): boolean {
  const { w, h } = markOf(line as XY[]), size = Math.hypot(w, h), n = line.length;
  if (w < 50 * fine || h < 30 * fine || lengthOf(line as XY[]) < size * 1.9) return false;
  // Its end may run past its beginning: any late point close to an early one closes it.
  const early = line.slice(0, Math.ceil(n * 0.15)), late = line.slice(Math.floor(n * 0.8));
  return far(line[0], line[n - 1]) < size * 0.22 || late.some((p) => early.some((q) => far(p, q) < size * 0.08));
}
/** What a loop holds: strokes that lie in it for the most part, everything else whose middle does. */
function within(loop: readonly XY[], elements: readonly CanvasElement[]): CanvasElement[] {
  const around = loop.map(([x, y]): Point => [x, y, 1]), { l, t, r, b } = markOf(loop as XY[]), inside = (x: number, y: number) => insidePolygon([x, y, 1], around);
  return elements.filter((e) => {
    if (e.by || e.x > r || e.y > b || e.x + e.w < l || e.y + e.h < t) return false;
    if (!isStroke(e)) return inside(e.x + e.w / 2, e.y + e.h / 2);
    const line = pointsOf(e);
    return line.filter(([x, y]) => inside(x + e.x, y + e.y)).length > 0.6 * line.length;
  });
}
/**
 * What a loop asks about that the pen rests at the end of; null where it is an ordinary circle. A question goes around writing
 * that was there, closely, and that writing is more than a sign or two: an orbit around a dot, a circle around the answer 5 and
 * a wheel are drawings, and a frame with corners is a box.
 */
export function loopedAt(loop: readonly XY[], elements: readonly CanvasElement[], shown: readonly Shown[], fine: number): Spot | null {
  if (!closes(loop, fine) || ["rectangle", "triangle"].includes(shapeIn(Float32Array.from(loop.flatMap(([x, y]) => [x, y, 0.5, 0, 0, 0])), fine)?.kind ?? "")) return null;
  const inside = within(loop, elements), ink = inside.filter((e) => e.kind === "pen"), room = bounds(inside), whole = markOf(loop as XY[]);
  if (!room || room.w < 0.4 * whole.w || room.h < 0.3 * whole.h) return null;
  const ids = new Set(ink.map(({ id }) => id)), read = shown.some(({ line }) => line.text.replace(/\s/g, "").length > 2 && line.strokes.filter((id) => ids.has(id)).length > 0.5 * line.strokes.length);
  return ink.length >= 3 || (ink.length && read) ? spotOf(inside, shown) : null;
}

/** These elements as a spot, with what was read of them. */
export function spotOf(elements: readonly CanvasElement[], shown: readonly Shown[], slides: readonly Slide[] = []): Spot {
  const own = new Set(elements.map(({ id }) => id)), room = roomOf(bounds(elements)!), said: string[] = [], formulas: Asked[] = [];
  const lines = shown.filter(({ line }) => line.text && line.strokes.some((id) => own.has(id))).sort((a, b) => a.room.t - b.room.t);
  for (const one of lines) {
    const { line, strokes } = one, marks = marksOf(strokes), all = line.strokes.filter((id) => own.has(id)).length > 0.9 * line.strokes.length;
    if (line.latex !== null) {
      const { parts, tex } = parsed(line.latex), placed = placesOf(parts, marks), some = all ? parts : partOf(parts, placed, own);
      if (!some.length) continue;
      const [at, to] = [some[0].at, some[some.length - 1].to];
      formulas.push({ parts: some, tex: tex.slice(at, to), placed, unsure: line.unsure.filter((doubt) => doubt.at >= at && doubt.to <= to), line: one });
      said.push(tex.slice(at, to));
    } else said.push(all ? line.text : wordsOf(marks, line.text).filter(({ of }) => of.filter(({ id }) => own.has(id)).length > 0.5 * of.length).map(({ word }) => word).join(" "));
  }
  for (const e of elements) if (e.text) said.push(e.text);
  const under = slides.find((slide) => Math.min(room.r, slide.x + slide.w) - Math.max(room.l, slide.x) > 0.6 * (room.r - room.l) && Math.min(room.b, slide.y + slide.h) - Math.max(room.t, slide.y) > 0.6 * (room.b - room.t));
  return { room, elements: [...elements], slide: under ? { of: under, part: onSlide(under, { x: room.l - 20, y: room.t - 20, w: room.r - room.l + 40, h: room.b - room.t + 40 }) } : null,
    reading: said.filter(Boolean).join("\n"), formula: formulas.length === 1 && lines.length === 1 ? formulas[0] : null };
}
/** The signs of a formula in its line, from the first to the last, whose strokes are among these. */
function partOf(parts: readonly Part[], placed: Placed[], own: ReadonlySet<string>): Part[] {
  const has = parts.map((part) => { const strokes = strokesAt(placed, part.at, part.to); return strokes.length > 0 && strokes.filter(({ id }) => own.has(id)).length > 0.6 * strokes.length; });
  return has.includes(true) ? parts.slice(has.indexOf(true), has.lastIndexOf(true) + 1) : [];
}
const onSlide = (slide: Slide, { x, y, w, h }: Bounds): Bounds => {
  const [l, t] = [Math.max(slide.x, x), Math.max(slide.y, y)];
  return { x: l, y: t, w: Math.min(slide.x + slide.w, x + w) - l, h: Math.min(slide.y + slide.h, y + h) - t };
};

/** How far beside a line of writing still points at it, in the page's units, as for its print (hand.svelte.ts). */
const BESIDE = 16, OVER = 12;
/** What of a slide is asked about, around the point. */
const PART = { w: 460, h: 300 };
/** How near a stroke has to be to be meant, and to another one to belong to the same drawing, in screen pixels. */
const NEAR = 24, JOINS = 18;
/** The formula, the word, the drawing or the part of a slide under a point; null where there is nothing. */
export function pointedAt([x, y]: readonly number[], elements: readonly CanvasElement[], shown: readonly Shown[], slides: readonly Slide[], fine: number): Spot | null {
  const his = elements.filter((e) => !e.by), over = shown.filter(({ line, room }) => line.text && x > room.l - BESIDE && x < room.r + BESIDE && y > room.t - OVER && y < room.b + OVER);
  const line = over.sort((a, b) => (a.room.r - a.room.l) * (a.room.b - a.room.t) - (b.room.r - b.room.l) * (b.room.b - b.room.t))[0];
  if (line?.line.latex !== undefined && line.line.latex !== null) return spotOf(line.strokes, shown, slides);
  if (line) {
    const words = wordsOf(marksOf(line.strokes), line.line.text).map(({ word, of }) => ({ word, of, box: markOf(of.flatMap((stroke) => stroke.line)) })), aside = (box: Room) => Math.max(box.l - x, x - box.r, 0);
    const word = words.reduce((near, one) => (aside(one.box) < aside(near.box) ? one : near)), own = new Set(word.of.map(({ id }) => id));
    const spot = spotOf(line.strokes.filter(({ id }) => own.has(id)), shown, slides);
    // A word alone says less than where it stands.
    return { ...spot, reading: words.length > 1 ? `${word.word}\nin the line: ${line.line.text}` : word.word };
  }
  const on = [...his].reverse().find((e) => !isStroke(e) && (e.kind === "box" ? x > e.x && x < e.x + e.w && y > e.y && y < e.y + e.h : hit(e, [x, y, 1], 4 * fine, [...elements])));
  if (on?.kind === "box") { const inside = held(on, his); if (inside.length) return spotOf(inside, shown, slides); }
  else if (on) return spotOf([on], shown, slides);
  const drawing = drawnAt([x, y], his.filter(isStroke), fine);
  if (drawing.length) return spotOf(drawing, shown, slides);
  const slide = slides.find((one) => x > one.x && y > one.y && x < one.x + one.w && y < one.y + one.h);
  if (!slide) return null;
  const part = onSlide(slide, { x: x - PART.w / 2, y: y - PART.h / 2, w: PART.w, h: PART.h });
  return { room: { l: x, t: y, r: x, b: y }, elements: [], slide: { of: slide, part }, reading: "", formula: null };
}
/** The strokes that hang together around a point. */
function drawnAt([x, y]: XY, strokes: readonly CanvasElement[], fine: number): CanvasElement[] {
  const first = strokes.filter((e) => hit(e, [x, y, 1], NEAR * fine, []));
  // In the middle of a drawing the point is on none of its lines.
  const own = new Set(first.length ? first : strokes.filter((e) => x > e.x && x < e.x + e.w && y > e.y && y < e.y + e.h)), room = JOINS * fine;
  for (let grew = own.size > 0; grew && own.size < 300; ) {
    grew = false;
    const has = [...own];
    for (const e of strokes) if (!own.has(e) && has.some((one) => e.x < one.x + one.w + room && e.x + e.w > one.x - room && e.y < one.y + one.h + room && e.y + e.h > one.y - room)) { own.add(e); grew = true; }
  }
  return strokes.filter((e) => own.has(e));
}

/** The same spot with the same ink has the same name, wherever it was moved to. */
export function nameOf({ room, elements, slide }: Spot): string {
  const at = (value: number) => Math.round(value * 4), parts = elements.map((e) => [e.kind, e.ink ?? e.text ?? e.attachment ?? JSON.stringify(e.points ?? e.fill), at(e.x - room.l), at(e.y - room.t), at(e.w), at(e.h)].join(" "));
  if (slide) parts.push([slide.of.file, slide.of.page, ...[slide.part.x - slide.of.x, slide.part.y - slide.of.y].map((value) => Math.round(value / 24))].join(" "));
  // Two hashes of 32 bits, multiplied on (cyrb53): a name, not a secret.
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const char of parts.join("\n")) { const code = char.codePointAt(0)!; a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(16).padStart(8, "0") + (a >>> 0).toString(16).padStart(8, "0");
}

export type Size = { w: number; h: number };
/** Where what is said comes to stand, in screen pixels: its left end and its middle. */
export type Place = { x: number; y: number; side: "right" | "left" | "under" | "over" };
/** Room kept to the edges of the page, and to the controls in its corner and at its foot. */
const EDGE = 16, FOOT = 76, CORNER = { l: 78, b: 190 };
/** Beside what was asked about, right of it if there is room, else where the least of his writing is in the way. */
export function placeFor(asked: Room, { w, h }: Size, stage: Size, others: readonly Room[], gap: number): Place {
  const [cy, below] = [(asked.t + asked.b) / 2, Math.max(EDGE, Math.min(stage.w - w - EDGE, asked.l))];
  const all: Place[] = [{ side: "right", x: asked.r + gap, y: cy }, { side: "under", x: below, y: asked.b + gap + h / 2 }, { side: "left", x: asked.l - gap - w, y: cy }, { side: "over", x: below, y: asked.t - gap - h / 2 }];
  let best = all[0], least = Infinity;
  for (const place of all) {
    const y = Math.max(EDGE + h / 2, Math.min(stage.h - FOOT - h / 2, place.y)), own = { l: place.x, t: y - h / 2, r: place.x + w, b: y + h / 2 };
    const shares = (one: Room) => Math.max(0, Math.min(own.r, one.r) - Math.max(own.l, one.l)) * Math.max(0, Math.min(own.b, one.b) - Math.max(own.t, one.t));
    const out = Math.max(0, EDGE - own.l) + Math.max(0, own.r - stage.w + EDGE), corner = shares({ l: stage.w - CORNER.l, t: 0, r: stage.w, b: CORNER.b });
    const cost = [...others, asked].reduce((sum, one) => sum + shares(one), 0) + out * h * 4 + corner * 4;
    if (cost < least - 1) { least = cost; best = { ...place, y }; }
  }
  return { ...best, x: Math.max(EDGE, Math.min(stage.w - w - EDGE, best.x)) };
}
