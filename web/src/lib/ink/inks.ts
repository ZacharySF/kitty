/**
 * The inks. Each says what its nib leaves at a point of the line; everything else, from the smoothing to the eraser and the
 * export, is the same for all. `fountain`, `ball`, `pencil` and `marker` are no longer in any menu: what was written with
 * them is drawn as it always was.
 */
export type Nib = "even" | "broad" | "brush" | "fresh" | "band" | "fountain" | "ball" | "pencil" | "marker";
/** Steps of darkness: 0 is hardly there, the last is solid. */
export const LEVELS = 8;
/** How hard it presses (0…1), how fast it goes (screen pixels a ms), how far the pen leans (degrees from upright), which way it goes, and how the edge of a broad nib stands (radians). */
export type Touch = { hard: number; speed: number; lean: number; way: number; edge: number };
export type Ink = {
  name: string;
  /** The width, in widths: 1 is the one that was chosen. */
  wide(at: Touch): number;
  /** The broadest it gets. */
  most: number;
  /** 0…1; an ink without it is solid, one with it lets the grain of the paper through. */
  dark?(at: Touch): number;
  /** Filled once at this opacity, so it never darkens where it crosses itself. */
  alpha?: number;
  /** Without pressure, as from a mouse, both ends run out over this many widths. */
  taper?: number;
  /** Both ends run out over this many widths, down to `least` of the width, with any pen. */
  ends?: { over: number; least: number };
  /** What stands in for the pressure where there is none, by the speed: a quick line is a light one. `n`: samples since it began. */
  loose(speed: number, n: number): number;
  /** Its ends are cut off straight. */
  flat?: true;
  /** It is brightest when it is written, and settles (fresh.ts). */
  settles?: true;
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const ease = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const press = (p: number) => Math.sin((clamp(p) * Math.PI) / 2);
/** How the width follows the pressure; `give`: how much the nib yields. */
const yields = (give: number, p: number) => (1 - give + 2 * give * press(p)) / (1 - give + 2 * give * press(0.5));
/** A pencil held low lies on its side: broad and faint. */
const flat = (lean: number) => ease((lean - 42) / 24);
const quick = (speed: number) => 0.62 - 0.42 * clamp(speed / 1.6);
/** From the middle on: a dot stands still, and is not the hardest press there is. */
const loose = (speed: number, n: number) => 0.5 + (0.78 / (1 + (speed / 0.35) ** 1.3) - 0.28) * (1 - 0.7 ** n);

export const INKS: Record<Nib, Ink> = {
  even: { name: "Even line", wide: () => 0.9, most: 0.9, loose },
  broad: { name: "Fountain pen", wide: ({ hard, way, edge }) => (0.367 + 1.667 * Math.abs(Math.sin(way - edge))) * (0.55 + 0.75 * hard), most: 2.65, ends: { over: 1.67, least: 0.55 }, loose },
  brush: { name: "Brush", wide: ({ hard }) => 0.233 + 4.133 * hard ** 2.1, most: 4.4, ends: { over: 5.33, least: 0.12 }, loose },
  fresh: { name: "Fresh ink", wide: ({ hard }) => 0.533 + 0.733 * hard, most: 1.6, ends: { over: 1.67, least: 0.6 }, loose, settles: true },
  band: { name: "Highlighter", wide: () => 1, most: 1, alpha: 0.38, loose, flat: true },
  fountain: { name: "Fountain pen", wide: ({ hard, speed }) => yields(0.62, hard) * (1 - 0.16 * clamp(speed / 2.2)), most: 1.4, taper: 2.5, loose: quick },
  ball: { name: "Ballpoint", wide: ({ hard }) => yields(0.16, hard), most: 1.2, taper: 1, loose: quick },
  pencil: { name: "Pencil", wide: ({ hard, lean }) => (0.62 + 0.5 * press(hard)) * (1 + 6 * flat(lean)), most: 8,
    dark: ({ hard, lean }) => (0.36 + 0.72 * press(hard)) * (1 - 0.5 * flat(lean)), taper: 1, loose: quick },
  marker: { name: "Highlighter", wide: () => 1, most: 1, alpha: 0.35, loose: quick },
};
/** What the pen can be, in the order of its menu; the highlighter is a tool of its own. */
export const PENS: readonly Nib[] = ["even", "broad", "brush", "fresh"];
