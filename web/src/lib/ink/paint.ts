/** Ink on a canvas: a stroke's shapes in the page's own units, filled once, with a pencil's grain where the paper shows through. */
import { INKS, LEVELS, type Nib } from "./inks.ts";
import { eachLevel, outline, rows, type Dabs, type Flat } from "./nibs.ts";

/** What is filled, a path for each darkness. */
export type Fills = { level: number; path: Path2D }[];
/** With the line through the middle, which keeps ink whole where it is thinner than a pixel. */
export type Shape = { fills: Fills; middle: Path2D | null };

export function fillsOf(dabs: Dabs, flat?: Flat, first = 0, last = rows(dabs) - 1): Fills {
  const paths = new Map<number, Path2D>();
  eachLevel(dabs, first, last, (level, from, to) => {
    let path = paths.get(level);
    if (!path) paths.set(level, (path = new Path2D()));
    outline(dabs, from, to, path, flat);
  });
  return [...paths].map(([level, path]) => ({ level, path }));
}
export function middleOf(dabs: Dabs): Path2D {
  const path = new Path2D();
  path.moveTo(dabs[0], dabs[1]);
  // A dot is a line to itself: its round ends show.
  if (dabs.length === 4) path.lineTo(dabs[0], dabs[1]);
  for (let i = 4; i < dabs.length; i += 4) path.lineTo(dabs[i], dabs[i + 1]);
  return path;
}

/** The tooth of the paper: a tile of heights, from which a darkness takes the highest. The same grains at every darkness, so stretches of one stroke meet without a seam. */
const TILE = 128;
/** Grains a unit of the page. */
const FINE = 2.2;
let tooth: Uint8Array | undefined;
function heights(): Uint8Array {
  if (tooth) return tooth;
  let seed = 9;
  const rough = Float32Array.from({ length: TILE * TILE }, () => (seed = (seed * 48271) % 2147483647) / 2147483647);
  // Each grain leans on its neighbours, so they stand in small clumps as on paper.
  const at = (x: number, y: number) => rough[((y + TILE) % TILE) * TILE + ((x + TILE) % TILE)];
  const soft = Float32Array.from(rough, (value, i) => { const x = i % TILE, y = (i / TILE) | 0; return value * 2 + at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1); });
  const order = Array.from(soft.keys()).sort((a, b) => soft[a] - soft[b]);
  tooth = new Uint8Array(TILE * TILE);
  order.forEach((grain, rank) => { tooth![grain] = (rank * 256) / order.length; });
  return tooth;
}
const grains = new Map<string, CanvasPattern>();
function grain(ctx: CanvasRenderingContext2D, color: string, level: number): CanvasPattern | null {
  const key = `${color} ${level}`, known = grains.get(key);
  if (known) return known;
  const tile = document.createElement("canvas"), on = tile.getContext("2d")!;
  tile.width = tile.height = TILE;
  on.fillStyle = color;
  on.fillRect(0, 0, TILE, TILE);
  const image = on.getImageData(0, 0, TILE, TILE), high = heights(), least = 236 - (256 * (level + 1.5)) / LEVELS;
  // Graphite is never black: the highest grains take most of it, and the rest fades towards the hollows.
  for (let i = 0; i < high.length; i++) image.data[i * 4 + 3] = Math.max(0, Math.min(205, (high[i] - least) * 1.7));
  on.putImageData(image, 0, 0);
  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) return null;
  if (grains.size > 64) grains.clear();
  grains.set(key, pattern);
  return pattern;
}

/**
 * Fills a shape. `zoom`: the scale it is drawn at; far out a line keeps the width of a pixel instead of falling apart. `at`:
 * where on the page its own origin is, so the grain is the paper's and not the stroke's. `glow`: how much broader it is all
 * round, as ink is that is still fresh.
 */
export function fillShape(ctx: CanvasRenderingContext2D, shape: Shape, color: string, nib: Nib, zoom: number, at: { x: number; y: number }, glow = 0) {
  const { alpha, dark } = INKS[nib], shade = ctx.globalAlpha;
  if (alpha) ctx.globalAlpha = alpha * shade;
  for (const { level, path } of shape.fills) {
    const rough = dark && level < LEVELS - 1 ? grain(ctx, color, level) : null;
    rough?.setTransform(new DOMMatrix([1 / FINE, 0, 0, 1 / FINE, -(at.x % (TILE / FINE)), -(at.y % (TILE / FINE))]));
    ctx.fillStyle = rough ?? color;
    ctx.fill(path);
    if (glow) { ctx.strokeStyle = color; ctx.lineWidth = glow; ctx.lineJoin = "round"; ctx.stroke(path); }
  }
  if (alpha) ctx.globalAlpha = shade;
  else if (shape.middle) keepWhole(ctx, shape.middle, color, zoom);
}
/** The least width of a line on the screen, in its pixels, once the page is made smaller than it is. */
export const leastWidth = (zoom: number) => Math.min(1, Math.max(0, (1 - zoom) * 2.5));
/** Draws the middle of a line at that width. */
export function keepWhole(ctx: CanvasRenderingContext2D, middle: Path2D, color: string, zoom: number) {
  const least = leastWidth(zoom);
  if (!least) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = least / zoom;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.stroke(middle);
}
