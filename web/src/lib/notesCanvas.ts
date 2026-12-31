import { apiFetch } from "./api.ts";
import { outlinePath, strokeOutline, strokeSamples, traceOutline, type FreehandOptions, type XY } from "./freehand.ts";
import { dabsOf, hold, lineOf } from "./ink/held.ts";
import { glowOf, shadeOf } from "./ink/fresh.ts";
import { INKS, LEVELS, type Nib } from "./ink/inks.ts";
import { svgPath } from "./ink/nibs.ts";
import { fillShape, fillsOf, middleOf, type Shape } from "./ink/paint.ts";
import { cut } from "./ink/cut.ts";
import { LETTER, onLetter, type Setting } from "./ink/letter.ts";
import { STRIDE, TIME, boundsOf, moved, pack, scaleFor, type Samples } from "./ink/samples.ts";
import type { Box, Painter } from "./ink/scene.ts";
import { drawSlide, slideAt, type Shown, type Slide } from "./ink/slides.ts";

export type Point = [number, number, number];
export type Viewport = { x: number; y: number; zoom: number };
export type Layer = {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
};
export type ElementKind =
  | "pen"
  | "highlighter"
  | "text"
  | "sticky"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "connector"
  | "image"
  /** A box around a formula (ink/boxes.ts): what lies in it is on the sheet of the page's class. */
  | "box";
export type CanvasElement = {
  id: string;
  kind: ElementKind;
  layer: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  fill: string;
  width: number;
  /** The two ends of a line, or the samples of a stroke from before strokes were packed. */
  points?: Point[];
  /** A stroke's samples, packed (ink/samples.ts), from its own top left. */
  ink?: string;
  nib?: Nib;
  /** When a stroke was begun or a box drawn, in ms since 1970; a stroke from before has none. */
  at?: number;
  text?: string;
  fontSize?: number;
  group?: string;
  attachment?: string;
  from?: string;
  to?: string;
  tags?: ("todo" | "important" | "question" | "definition")[];
  checked?: boolean;
  /** Rika drew or wrote this stroke, not he: it says so for good, keeps its colour, and never leaves the app. */
  by?: "rika";
};
export type CanvasDocument = {
  version: 1;
  grid: boolean;
  snap: boolean;
  /** `lined`, `grid`, `dotted` and `cornell` are of pages from before: nobody can choose them any more. */
  background?: "blank" | "engineering" | "lined" | "grid" | "dotted" | "cornell";
  /** The pages of PDFs that lie under everything: nothing on the page picks them up or erases them. */
  slides?: Slide[];
  layers: Layer[];
  elements: CanvasElement[];
};
export type Bounds = { x: number; y: number; w: number; h: number };
/** Navigation is deliberately stricter than panning: coherent, nearly level fingers, no scale change. */
export function noteTabSwipe(
  starts: readonly [Point, Point], ends: readonly [Point, Point],
  viewportWidth: number, elapsed: number,
): -1 | 0 | 1 {
  if (elapsed > 900) return 0;
  const dx1 = ends[0][0] - starts[0][0], dx2 = ends[1][0] - starts[1][0];
  const dx = (dx1 + dx2) / 2;
  const dy = Math.max(Math.abs(ends[0][1] - starts[0][1]), Math.abs(ends[1][1] - starts[1][1]));
  const initialDistance = Math.hypot(starts[0][0] - starts[1][0], starts[0][1] - starts[1][1]);
  const distance = Math.hypot(ends[0][0] - ends[1][0], ends[0][1] - ends[1][1]);
  if (initialDistance < 20 || Math.abs(distance / initialDistance - 1) > 0.08 ||
    Math.abs(dx) < Math.max(90, Math.min(160, viewportWidth * 0.18)) ||
    dx1 * dx2 <= 0 || Math.abs(dx1 - dx2) > 40 || dy >= Math.min(45, Math.abs(dx) * 0.35)) return 0;
  return dx < 0 ? 1 : -1;
}
/** Only the middle of a narrow edge is reserved; corners remain normal drawing/toolbar space. */
export function noteTabEdge(point: Point, width: number, height: number): -1 | 0 | 1 {
  if (point[1] < height * 0.3 || point[1] > height * 0.7) return 0;
  return point[0] <= 24 ? -1 : point[0] >= width - 24 ? 1 : 0;
}
// Documents are bounded JSON. JSON cloning also unwraps Svelte's reactive proxies.
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const uid = () => crypto.randomUUID().replaceAll("-", "");
/** The default ink is a light lavender; the paper is the theme's flat void colour. */
export const CANVAS_INK = "#e7dfef";
const hexColor = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
function channels(color: string): [number, number, number] | null {
  if (!hexColor.test(color)) return null;
  let hex = color.slice(1);
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}
function luminance([r, g, b]: [number, number, number]): number {
  const linear = (c: number) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
export function lightPaper(paper?: string): boolean {
  const sheet = paper ? channels(paper) : null;
  return sheet !== null && luminance(sheet) > 0.4;
}
/**
 * Stored colours never change. An ink that would vanish into the paper (a dark
 * ink on a dark theme's paper, a pale one on a light theme's) is drawn with its
 * lightness inverted, keeping its hue — the approach dark-mode note apps use.
 * `paper` is the theme's void colour; without it the paper is dark.
 */
export function displayColor(color: string, paper?: string): string {
  const ink = channels(color);
  if (!ink) return color;
  const light = lightPaper(paper);
  const shade = luminance(ink);
  if (light ? shade <= 0.45 : shade >= 0.12) return color;
  const [r, g, b] = ink;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    l = (max + min) / 2,
    d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h =
    d === 0
      ? 0
      : max === r
        ? ((g - b) / d) % 6
        : max === g
          ? (b - r) / d + 2
          : (r - g) / d + 4;
  const lightness = light ? Math.min(0.3, 1 - l) : Math.max(0.72, 1 - l),
    chroma = (1 - Math.abs(2 * lightness - 1)) * s;
  const x = chroma * (1 - Math.abs((h % 2) - 1)),
    m = lightness - chroma / 2;
  const [rr, gg, bb] =
    h < 1
      ? [chroma, x, 0]
      : h < 2
        ? [x, chroma, 0]
        : h < 3
          ? [0, chroma, x]
          : h < 4
            ? [0, x, chroma]
            : h < 5
              ? [x, 0, chroma]
              : [chroma, 0, x];
  return (
    "#" +
    [rr, gg, bb]
      .map((c) =>
        Math.round((c + m) * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
/** A colour's saturation (0 grey … 1 vivid). */
function saturation(color: string): number {
  const c = channels(color);
  if (!c) return 1;
  const max = Math.max(...c), min = Math.min(...c), l = (max + min) / 2;
  return max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
}
/**
 * Text on a sticky sits on its light fill, so it keeps the stored colour. On light paper a
 * translucent highlighter keeps a vivid colour (yellow stays yellow); a pale neutral one darkens.
 */
export const inkColor = (e: { kind: string; color: string }, paper?: string) =>
  e.kind === "sticky" || (e.kind === "highlighter" && lightPaper(paper) && saturation(e.color) >= 0.5) ? e.color : displayColor(e.color, paper);
/** A page is clean (no grid or dots) unless the user picked a paper pattern. */
export const paperPattern = (doc: CanvasDocument): NonNullable<CanvasDocument["background"]> => doc.background ?? "blank";
/** A square of the engineering pad: 5 mm on a screen 300 mm and 1536 px wide. */
export const SQUARE = 26;
/** How far apart the lines of the paper are, for what snaps to them. */
export const gridStep = (doc: CanvasDocument) => (doc.background === "engineering" ? SQUARE : 25);
export const emptyDocument = (): CanvasDocument => ({
  version: 1,
  grid: true,
  snap: false,
  layers: [{ id: "default", name: "Drawing", visible: true, locked: false }],
  elements: [],
});
export function world(x: number, y: number, v: Viewport): Point {
  return [(x - v.x) / v.zoom, (y - v.y) / v.zoom, 1];
}
export function zoomAt(
  v: Viewport,
  x: number,
  y: number,
  factor: number,
): Viewport {
  const zoom = Math.max(0.05, Math.min(20, v.zoom * factor));
  const p = world(x, y, v);
  return { x: x - p[0] * zoom, y: y - p[1] * zoom, zoom };
}
export function bounds(elements: readonly Bounds[]): Bounds | null {
  if (!elements.length) return null;
  const x = Math.min(...elements.map((e) => e.x)),
    y = Math.min(...elements.map((e) => e.y));
  return {
    x,
    y,
    w: Math.max(...elements.map((e) => e.x + e.w)) - x,
    h: Math.max(...elements.map((e) => e.y + e.h)) - y,
  };
}
/** Everything in sight, in the middle; never larger than it was drawn. */
export function fit(
  elements: readonly Bounds[],
  width: number,
  height: number,
): Viewport {
  const b = bounds(elements);
  if (!b) return { x: 0, y: 0, zoom: 1 };
  const zoom = Math.max(
    0.05,
    Math.min(
      1,
      (width - 100) / Math.max(b.w, 50),
      (height - 100) / Math.max(b.h, 50),
    ),
  );
  return {
    x: (width - b.w * zoom) / 2 - b.x * zoom,
    y: (height - b.h * zoom) / 2 - b.y * zoom,
    zoom,
  };
}
export const isStroke = (e: Pick<CanvasElement, "kind">) => e.kind === "pen" || e.kind === "highlighter";
const nibOf = (e: Pick<CanvasElement, "kind" | "nib">): Nib => e.nib ?? (e.kind === "highlighter" ? "marker" : "fountain");
/** The points a stroke or a line goes through, from its own top left. */
export const pointsOf = (e: CanvasElement): Point[] => (e.ink ? lineOf(e.ink) : (e.points ?? []));
/** When the first sample of a stroke was written: what is left of a cut one may begin later than it. */
export const beganAt = (e: CanvasElement) => (e.at === undefined ? undefined : e.at + (e.ink ? hold(e.ink).samples[TIME] : 0));
/** The element of a stroke that was just written at `zoom`; its samples are counted from `start`. */
export function inkElement(e: Omit<CanvasElement, "x" | "y" | "w" | "h" | "ink">, start: Point, samples: Samples, zoom: number): CanvasElement {
  const { x, y, w, h } = boundsOf(samples), scale = scaleFor(zoom), [left, top] = [Math.round(x * scale) / scale, Math.round(y * scale) / scale];
  // As fine as the samples: a page is not saved with fifteen digits of a pixel.
  const short = (value: number) => Number(value.toFixed(zoom > 4 ? 4 : 3));
  return { ...e, x: short(start[0] + left), y: short(start[1] + top), w: short(w), h: short(h), ink: pack(moved(samples, -left, -top), scale) };
}
/** What a round eraser at `p` leaves of a stroke, or null where it does not touch it. */
export function cutStroke(e: CanvasElement, p: Point, radius: number): CanvasElement[] | null {
  const reach = radius + e.width;
  if (p[0] < e.x - reach || p[1] < e.y - reach || p[0] > e.x + e.w + reach || p[1] > e.y + e.h + reach) return null;
  // A stroke from before is cut by its points and stays one of those.
  const samples = e.ink ? hold(e.ink).samples : Float32Array.from((e.points ?? []).flatMap(([x, y, press], i) => [x, y, press, 0, 0, i * 8]));
  return cut(samples, p[0] - e.x, p[1] - e.y, radius)?.map((piece) => {
    const { ink, points, x, y, w, h, ...rest } = { ...e, id: uid() };
    if (ink) return inkElement(rest, [x, y, 1], piece, hold(ink).scale / 100);
    return finishStroke({ ...rest, x, y, w, h, points: Array.from({ length: piece.length / STRIDE }, (_, i) => [piece[i * STRIDE], piece[i * STRIDE + 1], piece[i * STRIDE + 2]]) });
  }) ?? null;
}
export function finishStroke(e: CanvasElement): CanvasElement {
  if (!e.points?.length) return e;
  const left = Math.min(...e.points.map((p) => p[0])),
    top = Math.min(...e.points.map((p) => p[1]));
  const right = Math.max(...e.points.map((p) => p[0])),
    bottom = Math.max(...e.points.map((p) => p[1]));
  return {
    ...e,
    x: e.x + left,
    y: e.y + top,
    w: right - left,
    h: bottom - top,
    points: e.points.map((p) => [p[0] - left, p[1] - top, p[2]]),
  };
}
export function endpoints(
  e: CanvasElement,
  all: CanvasElement[],
): [Point, Point] {
  if (e.kind === "connector") {
    const from = all.find((v) => v.id === e.from),
      to = all.find((v) => v.id === e.to);
    if (from && to)
      return [
        [from.x + from.w / 2, from.y + from.h / 2, 1],
        [to.x + to.w / 2, to.y + to.h / 2, 1],
      ];
  }
  const a = e.points?.[0] ?? [0, 0, 1],
    b = e.points?.[1] ?? [e.w, e.h, 1];
  return [
    [a[0] + e.x, a[1] + e.y, a[2]],
    [b[0] + e.x, b[1] + e.y, b[2]],
  ];
}
export function distanceSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    d = dx * dx + dy * dy;
  const t = d
    ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d))
    : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
export function editable(e: CanvasElement, doc: CanvasDocument): boolean {
  const l = doc.layers.find((l) => l.id === e.layer);
  return !!l?.visible && !l.locked;
}
export function hit(
  e: CanvasElement,
  p: Point,
  tolerance: number,
  all: CanvasElement[],
): boolean {
  if (isStroke(e)) {
    const reach = tolerance + (e.width * INKS[nibOf(e)].most) / 2;
    if (p[0] < e.x - reach || p[1] < e.y - reach || p[0] > e.x + e.w + reach || p[1] > e.y + e.h + reach) return false;
    if (e.ink) {
      const dabs = dabsOf(e.ink, nibOf(e), e.width), at = (i: number): Point => [dabs[i] + e.x, dabs[i + 1] + e.y, 1];
      for (let i = 0; i < dabs.length; i += 4) if (distanceSegment(p, at(Math.max(0, i - 4)), at(i)) <= tolerance + dabs[i + 2]) return true;
      return false;
    }
    const pts = pointsOf(e);
    if (pts.length === 1)
      return (
        Math.hypot(p[0] - e.x - pts[0][0], p[1] - e.y - pts[0][1]) <=
        tolerance + e.width / 2
      );
    for (let i = 1; i < pts.length; i++)
      if (
        distanceSegment(
          p,
          [pts[i - 1][0] + e.x, pts[i - 1][1] + e.y, 1],
          [pts[i][0] + e.x, pts[i][1] + e.y, 1],
        ) <=
        tolerance + (e.width * Math.max(pts[i][2], 0.1)) / 2
      )
        return true;
    return false;
  }
  if (["line", "arrow", "connector"].includes(e.kind)) {
    const [a, b] = endpoints(e, all);
    return distanceSegment(p, a, b) <= tolerance + e.width / 2;
  }
  // A box is its four lines; what it holds is there to be written on, picked and erased.
  if (e.kind === "box") return boxLines(e).some(([a, b]) => distanceSegment(p, a, b) <= tolerance + e.width / 2);
  return (
    p[0] >= e.x - tolerance &&
    p[0] <= e.x + e.w + tolerance &&
    p[1] >= e.y - tolerance &&
    p[1] <= e.y + e.h + tolerance
  );
}
/** The four sides of a box. */
export function boxLines({ x, y, w, h }: Bounds): [Point, Point][] {
  const at: Point[] = [[x, y, 1], [x + w, y, 1], [x + w, y + h, 1], [x, y + h, 1]];
  return at.map((from, i) => [from, at[(i + 1) % 4]]);
}
export function hitTop(
  doc: CanvasDocument,
  p: Point,
  tolerance: number,
): CanvasElement | undefined {
  return ordered(doc)
    .reverse()
    .find((e) => editable(e, doc) && hit(e, p, tolerance, doc.elements));
}
/** The visible elements, the lowest first. */
export function ordered(doc: CanvasDocument): CanvasElement[] {
  return doc.layers.flatMap((layer) =>
    layer.visible ? bandsUnder(doc.elements.filter((e) => e.layer === layer.id)) : [],
  );
}
const isBand = (e: CanvasElement) => e.nib === "band";
/** The marker's bands lie behind the words of their layer, but on whatever would hide them. */
function bandsUnder(elements: CanvasElement[]): CanvasElement[] {
  if (!elements.some(isBand)) return elements;
  const out: CanvasElement[] = [];
  let low = 0;
  for (const e of elements) {
    if (isBand(e)) { out.splice(low++, 0, e); continue; }
    out.push(e);
    if (hides(e)) low = out.length;
  }
  return out;
}
const hides = (e: CanvasElement) => e.kind === "image" || e.kind === "sticky" || ((e.kind === "rect" || e.kind === "ellipse") && e.fill !== "none");
type Blend = "source-over" | "lighten" | "multiply";
/** How a band is laid over the slide it is on, so the slide's own words keep their colour. */
const blendOf = (e: CanvasElement, slides: readonly Shown[]): Blend => {
  const under = isBand(e) && slideAt(slides, e.x + e.w / 2, e.y + e.h / 2);
  return under ? (under.light ? "multiply" : "lighten") : "source-over";
};
/** The same while the band is being drawn, over all that stands at (x, y) already. */
export function wetBlend(doc: CanvasDocument, slides: readonly Shown[], x: number, y: number, paper: string): Blend {
  if (doc.elements.some((e) => hides(e) && x > e.x && y > e.y && x < e.x + e.w && y < e.y + e.h)) return "source-over";
  return (slideAt(slides, x, y)?.light ?? lightPaper(paper)) ? "multiply" : "lighten";
}
export function removeElements(
  doc: CanvasDocument,
  ids: Set<string>,
): CanvasDocument {
  return {
    ...doc,
    elements: doc.elements.filter(
      (e) =>
        !ids.has(e.id) &&
        !(
          e.kind === "connector" &&
          (ids.has(e.from ?? "") || ids.has(e.to ?? ""))
        ),
    ),
  };
}
export function insidePolygon(p: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i],
      b = polygon[j];
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  return inside;
}
export function lassoSelection(
  doc: CanvasDocument,
  polygon: Point[],
): string[] {
  return doc.elements
    .filter(
      (e) =>
        editable(e, doc) &&
        (e.kind === "box" ? boxLines(e).every(([p]) => insidePolygon(p, polygon)) : pointsOf(e).some((p) =>
          insidePolygon([e.x + p[0], e.y + p[1], 1], polygon),
        ) ||
          insidePolygon([e.x + e.w / 2, e.y + e.h / 2, 1], polygon)),
    )
    .map((e) => e.id);
}
export function expandGroups(doc: CanvasDocument, ids: string[]): string[] {
  const groups = new Set(
    doc.elements
      .filter((e) => ids.includes(e.id) && e.group)
      .map((e) => e.group),
  );
  return doc.elements
    .filter(
      (e) =>
        editable(e, doc) &&
        (ids.includes(e.id) || (!!e.group && groups.has(e.group))),
    )
    .map((e) => e.id);
}
export function resizeElement(
  e: CanvasElement,
  old: Bounds,
  next: Bounds,
): CanvasElement {
  const sx = next.w / Math.max(old.w, 1),
    sy = next.h / Math.max(old.h, 1);
  return {
    ...e,
    x: next.x + (e.x - old.x) * sx,
    y: next.y + (e.y - old.y) * sy,
    w: e.w * sx,
    h: e.h * sy,
    // Writing that is made larger is written larger: its line grows with it.
    width: isStroke(e) ? Math.max(0.1, Math.min(100, e.width * Math.sqrt(sx * sy))) : e.width,
    points: e.points?.map((p) => [p[0] * sx, p[1] * sy, p[2]]),
    ink: e.ink && pack(moved(hold(e.ink).samples, 0, 0, sx, sy), Math.max(4, Math.round(hold(e.ink).scale / Math.max(sx, sy, 0.01)))),
    fontSize: e.fontSize
      ? Math.max(8, Math.min(120, e.fontSize * Math.min(sx, sy)))
      : undefined,
  };
}
export function wrapText(text: string, maxChars: number): string[] {
  return text.split("\n").flatMap((line) => {
    if (!line) return [""];
    const out: string[] = [];
    while (line.length > maxChars) {
      let end = line.lastIndexOf(" ", maxChars);
      if (end < 1) end = maxChars;
      out.push(line.slice(0, end));
      line = line.slice(end).trimStart();
    }
    out.push(line);
    return out;
  });
}
/** Pens taper and follow pressure (or speed); highlighters are a flat marker of uniform width. */
export function inkOptions(e: Pick<CanvasElement, "kind" | "width">): FreehandOptions {
  return e.kind === "highlighter"
    ? { size: e.width, thinning: 0, streamline: 0.5, taper: 0, simulatePressure: false }
    : { size: e.width, thinning: 0.6, streamline: 0.4, taper: e.width * 2.5 };
}
/** The outline of a stroke from before strokes were packed, in its own coordinates (add `e.x`, `e.y`). */
export const strokeShape = (e: CanvasElement): XY[] => strokeOutline(e.points ?? [], inkOptions(e));
/** What is drawn of a stroke, by what it is made of: neither its points nor its text ever change in place. */
const shapes = new WeakMap<object, { of: string; shape: Shape }>();
function strokePaths(e: CanvasElement): Shape {
  const dabs = e.ink ? dabsOf(e.ink, nibOf(e), e.width) : null, key = dabs ?? e.points!, of = dabs ? "" : `${e.kind} ${e.width}`, known = shapes.get(key);
  if (known?.of === of) return known.shape;
  let shape: Shape;
  if (dabs) shape = { fills: fillsOf(dabs, INKS[nibOf(e)].flat && { start: true, end: true }), middle: middleOf(dabs) };
  else {
    const path = new Path2D(), middle = new Path2D();
    traceOutline(path, strokeShape(e));
    strokeSamples(e.points ?? [], inkOptions(e)).forEach((s, i) => (i ? middle.lineTo(s.x, s.y) : middle.moveTo(s.x, s.y)));
    shape = { fills: [{ level: LEVELS - 1, path }], middle };
  }
  shapes.set(key, { of, shape });
  return shape;
}
/** The colour a stroke is drawn in, `age` (0…1) into settling if its ink does. */
export const strokeColor = (e: Pick<CanvasElement, "kind" | "color" | "nib">, paper: string, age = 1) => {
  const color = inkColor(e, paper);
  return INKS[nibOf(e)].settles ? shadeOf(color, paper, age) : color;
};
/** A stroke where it lies, at the scale it is drawn at. */
export function drawInk(ctx: CanvasRenderingContext2D, e: CanvasElement, paper: string, zoom = 1, age = 1, blend: Blend = "source-over") {
  ctx.save();
  ctx.translate(e.x, e.y);
  if (blend !== "source-over") ctx.globalCompositeOperation = blend;
  fillShape(ctx, strokePaths(e), strokeColor(e, paper, age), nibOf(e), zoom, e, INKS[nibOf(e)].settles && glowOf(e.width, age));
  ctx.restore();
}
function drawElement(
  ctx: CanvasRenderingContext2D,
  e: CanvasElement,
  images: Map<string, HTMLImageElement>,
  paper: string,
) {
  ctx.save();
  const ink = inkColor(e, paper);
  ctx.strokeStyle = ink;
  ctx.fillStyle = e.fill === "none" ? "transparent" : e.fill;
  ctx.lineWidth = e.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (["line", "arrow", "connector"].includes(e.kind)) {
    // A connector comes with its ends already looked up (`painted`).
    const [a, b] = endpoints(e, []);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    if (e.kind !== "line") {
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]),
        n = Math.max(10, e.width * 4);
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(
        b[0] - n * Math.cos(angle - 0.5),
        b[1] - n * Math.sin(angle - 0.5),
      );
      ctx.lineTo(
        b[0] - n * Math.cos(angle + 0.5),
        b[1] - n * Math.sin(angle + 0.5),
      );
      ctx.closePath();
      ctx.fill();
    }
  } else if (e.kind === "image") {
    const image = images.get(e.attachment ?? "");
    if (image?.complete && image.naturalWidth)
      ctx.drawImage(image, e.x, e.y, e.w, e.h);
    else {
      // A faint wash of the ink until the reference loads.
      ctx.fillStyle = ink;
      ctx.globalAlpha = 0.08;
      ctx.fillRect(e.x, e.y, e.w, e.h);
      ctx.globalAlpha = 1;
      ctx.strokeRect(e.x, e.y, e.w, e.h);
      ctx.font = "16px sans-serif";
      ctx.fillText("Loading local reference…", e.x + 12, e.y + 25);
    }
  } else if (e.kind === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(
      e.x + e.w / 2,
      e.y + e.h / 2,
      e.w / 2,
      e.h / 2,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.stroke();
  } else if (e.kind === "box") {
    ctx.beginPath();
    ctx.roundRect(e.x, e.y, e.w, e.h, ROUND);
    ctx.stroke();
  } else if (e.kind === "rect") {
    ctx.fillRect(e.x, e.y, e.w, e.h);
    ctx.strokeRect(e.x, e.y, e.w, e.h);
  } else {
    if (e.kind === "sticky") {
      ctx.fillStyle = e.fill === "none" ? "#fff2a8" : e.fill;
      ctx.fillRect(e.x, e.y, e.w, e.h);
      ctx.strokeRect(e.x, e.y, e.w, e.h);
    }
    ctx.fillStyle = ink;
    const size = e.fontSize ?? 20;
    ctx.font = `${size}px sans-serif`;
    ctx.textBaseline = "top";
    linesOf(e).forEach((line, i) =>
      ctx.fillText(line, e.x + 8, e.y + 8 + i * size * 1.3),
    );
  }
  ctx.restore();
}
/** How round the corners of a box are. */
export const ROUND = 10;
const linesOf = (e: CanvasElement) => wrapText(e.text ?? "", Math.max(1, Math.floor((e.w - 16) / ((e.fontSize ?? 20) * 0.6))));

/** The elements as they are drawn, the lowest first. A connector takes its ends along, so moving either is a change of its own. */
const joined = new WeakMap<CanvasElement, { from?: CanvasElement; to?: CanvasElement; e: CanvasElement }>();
const lists = new WeakMap<CanvasDocument, CanvasElement[]>();
export function painted(doc: CanvasDocument): CanvasElement[] {
  let list = lists.get(doc);
  if (!list) lists.set(doc, (list = withEnds(doc)));
  return list;
}
function withEnds(doc: CanvasDocument): CanvasElement[] {
  const all = ordered(doc);
  if (!all.some((e) => e.kind === "connector")) return all;
  const byId = new Map(doc.elements.map((e) => [e.id, e]));
  return all.map((e) => {
    if (e.kind !== "connector") return e;
    const from = byId.get(e.from ?? ""), to = byId.get(e.to ?? ""), known = joined.get(e);
    if (known && known.from === from && known.to === to) return known.e;
    const [a, b] = endpoints(e, doc.elements), x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
    const drawn = { ...e, x, y, w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]), points: [a, b].map((p): Point => [p[0] - x, p[1] - y, 1]) };
    joined.set(e, { from, to, e: drawn });
    return drawn;
  });
}
/** Where an element can leave a mark: ink reaches past its line, an arrow's head past its end, text below its box. */
const marks = new WeakMap<CanvasElement, Box>();
export function markBox(e: CanvasElement): Box {
  let box = marks.get(e);
  if (!box) {
    const past = isStroke(e) ? e.width * (INKS[nibOf(e)].most / 2 + 0.5) : e.kind === "arrow" || e.kind === "connector" ? Math.max(10, e.width * 4) : e.width;
    const h = e.kind === "text" || e.kind === "sticky" ? Math.max(e.h, 16 + linesOf(e).length * (e.fontSize ?? 20) * 1.3) : e.h;
    marks.set(e, (box = { x: e.x - past, y: e.y - past, w: e.w + 2 * past, h: h + 2 * past }));
  }
  return box;
}
/** The engineering pad's lines, every fifth a little stronger. */
const PAD = { dark: ["#0f2418", "#1c4430"], light: ["#dfeee4", "#b5d3c1"] };
/** On whole pixels of the screen, so all are equally strong. */
function paintPad(ctx: CanvasRenderingContext2D, v: Viewport, width: number, height: number, paper: string) {
  const ratio = ctx.getTransform().a, zoom = v.zoom * ratio, tones = PAD[lightPaper(paper) ? "light" : "dark"], thin = Math.max(1, Math.round(ratio * Math.min(2, v.zoom)));
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const [every, tone] of [[1, tones[0]], [5, tones[1]]] as const) {
    if (every * SQUARE * v.zoom < 5) continue;
    ctx.fillStyle = tone;
    const lines = (offset: number, size: number, line: (at: number) => void) => {
      for (let i = Math.ceil(-offset / (every * SQUARE * zoom)); i * every * SQUARE * zoom + offset <= size; i++) if (every === 5 || i % 5) line(Math.round(i * every * SQUARE * zoom + offset));
    };
    lines(v.x * ratio, width * ratio, (x) => ctx.fillRect(x, 0, thin, height * ratio));
    lines(v.y * ratio, height * ratio, (y) => ctx.fillRect(0, y, width * ratio, thin));
  }
  ctx.restore();
}
/**
 * A pattern of a page from before on an infinite canvas: it pans and scales with the view, the spacing
 * grows ×5 when zoomed far out (the finer level fades out first) and it fades away below 30%.
 */
function paintPaper(ctx: CanvasRenderingContext2D, pattern: NonNullable<CanvasDocument["background"]>, v: Viewport, width: number, height: number, ink: string) {
  const shown = Math.min(1, Math.max(0, (v.zoom - 0.1) / 0.2));
  if (pattern === "blank" || !shown) return;
  let step = 25 * v.zoom;
  while (step < 12) step *= 5;
  const fine = Math.min(1, (step - 12) / 18);
  const levels: [number, number][] = [[step, fine], [step * 5, 1 - fine]];
  ctx.save();
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  for (const [spacing, weight] of levels) {
    if (weight <= 0.01) continue;
    const ox = ((v.x % spacing) + spacing) % spacing, oy = ((v.y % spacing) + spacing) % spacing;
    ctx.globalAlpha = (pattern === "dotted" ? 0.3 : 0.14) * shown * weight;
    ctx.beginPath();
    if (pattern === "dotted") {
      const r = Math.max(0.7, Math.min(1.3, v.zoom));
      for (let x = ox; x < width; x += spacing)
        for (let y = oy; y < height; y += spacing) {
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
      ctx.fill();
    } else {
      ctx.lineWidth = 0.6;
      for (let y = oy; y < height; y += spacing) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
      if (pattern === "grid") for (let x = ox; x < width; x += spacing) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
      ctx.stroke();
    }
  }
  if (pattern === "cornell") {
    ctx.globalAlpha = 0.14 * shown;
    ctx.beginPath();
    const margin = width * 0.27;
    ctx.moveTo(margin, 0); ctx.lineTo(margin, height);
    ctx.moveTo(0, height * 0.8); ctx.lineTo(width, height * 0.8);
    ctx.stroke();
  }
  ctx.restore();
}
export type PageItem = CanvasElement | Shown;
/** What of a page is not in its document. */
export type Lively = {
  /** The slides with what is there of their pictures. */
  slides?: readonly Shown[];
  /** How strongly an element is drawn, 0…1: one that is drawn elsewhere for the moment is not drawn at all. */
  shade?(e: CanvasElement): number;
  /** Another one: all of it is shaded anew. */
  turn?: number;
  /** How far a stroke's ink has settled, 0…1. */
  age?(e: CanvasElement): number;
  /** Strokes whose ink looks different than when it was last drawn. */
  again?: readonly CanvasElement[];
  /** The paper is see-through: a theme's art shows behind it. */
  open?: boolean;
};
const NOTHING: readonly Shown[] = [];
/** The same list while nothing in it changed, so the scene knows at once. */
let listed: { of: unknown[]; items: PageItem[] } | null = null;
function itemsOf(doc: CanvasDocument, slides: readonly Shown[]): readonly PageItem[] {
  const ink = painted(doc), of = [ink, slides];
  if (!slides.length) return ink;
  if (!listed || of.some((part, i) => part !== listed!.of[i])) listed = { of, items: [...slides, ...ink] };
  return listed.items;
}
/** The page for the scene that draws it. `ink` and `paper`: the theme's text and void colours; `epoch` counts loaded pictures. */
export function pagePainter(doc: CanvasDocument, images: Map<string, HTMLImageElement>, ink: string, paper: string, epoch = 0, { slides = NOTHING, shade, turn = 0, age, again, open = false }: Lively = {}): Painter<PageItem> {
  const pattern = paperPattern(doc);
  return {
    items: itemsOf(doc, slides),
    again,
    box: (item) => ("slide" in item ? item.slide : markBox(item)),
    draw: (ctx, item, zoom) => {
      if ("slide" in item) return drawSlide(ctx, item);
      const strong = shade?.(item) ?? 1;
      if (!strong) return;
      ctx.globalAlpha = strong;
      if (isStroke(item)) drawInk(ctx, item, paper, zoom, age?.(item), blendOf(item, slides));
      else drawElement(ctx, item, images, paper);
      ctx.globalAlpha = 1;
    },
    ground: (ctx, view, width, height) => {
      if (open) ctx.clearRect(0, 0, width, height);
      else {
        ctx.fillStyle = paper;
        ctx.fillRect(0, 0, width, height);
      }
      if (pattern === "engineering") paintPad(ctx, view, width, height, paper);
      else paintPaper(ctx, pattern, view, width, height, ink);
    },
    // The lines of Cornell paper stand still while the page moves: it is drawn whole each time.
    look: [pattern === "cornell" ? {} : pattern, ink, paper, epoch, turn, open],
  };
}
/** The page as it may leave the app, as a picture or a file: without what Rika put on it. */
export const hisOwn = (doc: CanvasDocument): CanvasDocument => (doc.elements.some((e) => e.by) ? { ...doc, elements: doc.elements.filter((e) => !e.by) } : doc);
const escapeXML = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c]!,
  );
export const sixDigits = (color: string) => `#${(channels(color) ?? [0, 0, 0]).map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`;
/** The pictures on a page, as text that can stand in an SVG. */
async function picturesOf(doc: CanvasDocument): Promise<Map<string, string>> {
  const refs = new Map<string, string>();
  for (const e of doc.elements.filter((e) => e.kind === "image"))
    if (!refs.has(e.attachment!)) {
      const response = await apiFetch(
        `/notes/attachments/${encodeURIComponent(e.attachment!)}`,
      );
      if (!response.ok)
        throw new Error("Reference unavailable; export stopped");
      const blob = await response.blob();
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Cannot read reference"));
        reader.readAsDataURL(blob);
      });
      refs.set(e.attachment!, data);
    }
  return refs;
}
/** What says how a band blends in a PDF made of this: an SVG's own way does not reach it (kitty.core.note_slides, `BLENDED`). */
const BLENDED = { "source-over": "", lighten: "0.381", multiply: "0.382" };
/** The elements in the words of an SVG, the lowest first. */
function svgParts(elements: readonly CanvasElement[], doc: CanvasDocument, background: string, refs: Map<string, string>, shown: readonly Shown[], forPDF = false): string {
  return elements.map((e) => {
    const ink = escapeXML(isStroke(e) ? strokeColor(e, background) : inkColor(e, background));
    const style = `stroke="${ink}" stroke-width="${e.width}" fill="${escapeXML(e.fill)}" stroke-linecap="round" stroke-linejoin="round"`;
    if (isStroke(e)) {
      const { alpha, flat } = INKS[nibOf(e)], blend = blendOf(e, shown);
      const opacity = alpha ? ` fill-opacity="${(forPDF && BLENDED[blend]) || alpha}"${blend === "source-over" || forPDF ? "" : ` style="mix-blend-mode:${blend}"`}` : "";
      return `<path d="${e.ink ? svgPath(dabsOf(e.ink, nibOf(e), e.width), e.x, e.y, flat) : outlinePath(strokeShape(e), e.x, e.y)}" fill="${ink}"${opacity}/>`;
    }
    if (["line", "arrow", "connector"].includes(e.kind)) {
      const [a, z] = endpoints(e, doc.elements);
      let head = "";
      if (e.kind !== "line") {
        const angle = Math.atan2(z[1] - a[1], z[0] - a[0]),
          n = Math.max(10, e.width * 4);
        head = `<polygon points="${z[0]},${z[1]} ${z[0] - n * Math.cos(angle - 0.5)},${z[1] - n * Math.sin(angle - 0.5)} ${z[0] - n * Math.cos(angle + 0.5)},${z[1] - n * Math.sin(angle + 0.5)}" fill="${ink}"/>`;
      }
      return `<path d="M ${a[0]} ${a[1]} L ${z[0]} ${z[1]}" ${style}/>${head}`;
    }
    if (e.kind === "ellipse")
      return `<ellipse cx="${e.x + e.w / 2}" cy="${e.y + e.h / 2}" rx="${e.w / 2}" ry="${e.h / 2}" ${style}/>`;
    if (e.kind === "rect" || e.kind === "box")
      return `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}"${e.kind === "box" ? ` rx="${ROUND}"` : ""} ${style}/>`;
    if (e.kind === "image")
      return `<image x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" ${forPDF ? "xlink:" : ""}href="${escapeXML(refs.get(e.attachment!)!)}"/>`;
    const size = e.fontSize ?? 20;
    const lines = wrapText(
      e.text ?? "",
      Math.max(1, Math.floor((e.w - 16) / (size * 0.6))),
    );
    const rect =
      e.kind === "sticky"
        ? `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="${e.fill === "none" ? "#fff2a8" : e.fill}" stroke="${e.color}" stroke-width="${e.width}"/>`
        : "";
    return `${rect}<text font-family="sans-serif" font-size="${size}" fill="${ink}">${lines.map((line, i) => `<tspan x="${e.x + 8}" y="${e.y + 8 + size + i * size * 1.3}">${escapeXML(line)}</tspan>`).join("")}</text>`;
  }).join("");
}
const svgOf = (view: Bounds, parts: string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${view.w}" height="${view.h}" viewBox="${view.x} ${view.y} ${view.w} ${view.h}">${parts}</svg>`;
/** `background` is the theme's flat void colour the page was drawn on; `picture`: a slide's own, as text. */
export async function exportSVG(page: CanvasDocument, background: string, shown: readonly Shown[] = [], picture?: (slide: Slide) => Promise<string>): Promise<string> {
  const doc = hisOwn(page);
  const slides = (picture && doc.slides) || [], b = bounds([...slides, ...ordered(doc)]) ?? { x: 0, y: 0, w: 800, h: 600 };
  const view = {
    x: b.x - 30,
    y: b.y - 30,
    w: Math.max(100, b.w + 60),
    h: Math.max(100, b.h + 60),
  };
  let under = `<rect x="${view.x}" y="${view.y}" width="${view.w}" height="${view.h}" fill="${escapeXML(background)}"/>`;
  for (const slide of slides) under += `<image x="${slide.x}" y="${slide.y}" width="${slide.w}" height="${slide.h}" preserveAspectRatio="none" href="${await picture!(slide)}"/>`;
  return svgOf(view, under + svgParts(ordered(doc), doc, background, await picturesOf(doc), shown));
}
/** One page of an exported PDF: its slides, counted from its corner, and its ink as an SVG. */
export type Sheet = { w: number; h: number; ink: string; slides: { file: string; page: number; x: number; y: number; w: number; h: number; dark: boolean }[] };
/** Around the slides and what is written beside them, in the page's units. */
const MARGIN = 24;
/** The page cut between its slides, so all of it is on one sheet or the next; what stands below the last goes on in sheets as high. */
export async function sheetsOf(page: CanvasDocument, paper: string, shown: readonly Shown[]): Promise<Sheet[]> {
  const doc = hisOwn(page);
  const slides = [...(doc.slides ?? [])].sort((a, b) => a.y - b.y), refs = await picturesOf(doc);
  const all = bounds([...slides, ...painted(doc).map(markBox)])!;
  const x = all.x - MARGIN, w = all.w + 2 * MARGIN, cuts = [Math.min(all.y, slides[0].y) - MARGIN];
  slides.forEach((slide, i) => { const next = slides[i + 1], end = slide.y + slide.h; cuts.push(Math.max(cuts[i] + 1, next ? (end + next.y) / 2 : end + MARGIN)); });
  const high = slides[slides.length - 1].h + 2 * MARGIN;
  while (cuts[cuts.length - 1] < all.y + all.h) cuts.push(cuts[cuts.length - 1] + high);
  return cuts.slice(1).map((bottom, i): Sheet => {
    const sheet = { x, y: cuts[i], w, h: bottom - cuts[i] }, on = (e: Bounds) => e.y < bottom && e.y + e.h > sheet.y;
    const drawn = painted(doc).filter((e) => on(markBox(e)));
    return { w, h: sheet.h, ink: drawn.length ? svgOf(sheet, svgParts(drawn, doc, paper, refs, shown, true)) : "",
      slides: slides.filter(on).map(({ file, page, own, ...at }) => ({ file, page, x: at.x - x, y: at.y - sheet.y, w: at.w, h: at.h, dark: !own && !lightPaper(paper) })) };
  });
}
/** The formulas of a class on one letter page, his ink on white, as the one sheet of a PDF. An exam's has headings (`head`), a setting of its own and no name. */
export async function letterOf(name: string, formulas: readonly { at: Bounds; elements: CanvasElement[]; head?: boolean }[], setting?: Setting): Promise<Sheet> {
  const page = emptyDocument(), places = onLetter(formulas.map(({ at, head }) => ({ ...at, head })), setting), refs = await picturesOf({ ...page, elements: formulas.flatMap(({ elements }) => elements) });
  const parts = formulas.map(({ at, elements }, i) => {
    const { x, y, scale } = places[i];
    // Small as it may be, no line is thinner than a printer draws it well.
    const drawn = elements.filter((e) => !e.by).map((e) => (isStroke(e) ? { ...e, width: Math.max(e.width, 1.1 / scale) } : e));
    return `<g transform="translate(${x} ${y}) scale(${scale}) translate(${-at.x} ${-at.y})">${svgParts(drawn, page, "#ffffff", refs, [], true)}</g>`;
  });
  return { ...LETTER, slides: [], ink: svgOf({ x: 0, y: 0, ...LETTER }, `${name && `<text x="54" y="66" font-family="sans-serif" font-size="13" fill="#6e6e73">${escapeXML(name)}</text>`}${parts.join("")}`) };
}
/** What is drawn on a part of a page, on white paper, for a clean copy of it. */
export async function drawnOn(elements: readonly CanvasElement[], part: Bounds): Promise<string> {
  const page = { ...emptyDocument(), elements: elements.map((e) => ({ ...e, layer: "default" })) };
  return svgOf(part, svgParts(painted(page), page, "#ffffff", await picturesOf(page), [], true));
}
export async function svgPNG(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Cannot rasterize SVG"));
      image.src = url;
    });
    const scale = Math.min(1, 4096 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas
      .getContext("2d")!
      .drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("PNG export failed"))),
        "image/png",
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
