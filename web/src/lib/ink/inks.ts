/**
 * The inks. Each says what its nib leaves at a point of the line; everything else, from the smoothing to the eraser and the
 * export, is the same for all.
 */
export type Nib = "fountain" | "ball" | "pencil" | "marker";
/** Steps of darkness: 0 is hardly there, the last is solid. */
export const LEVELS = 8;
/** How hard it presses (0…1), how fast it goes (screen pixels a ms), how far the pen leans (degrees from upright), and which way it goes (radians). */
export type Touch = { hard: number; speed: number; lean: number; way: number };
export type Ink = {
  name: string;
  /** The width, in widths: 1 is the one that was chosen, at half pressure. */
  wide(at: Touch): number;
  /** The broadest it gets. */
  most: number;
  /** 0…1; an ink without it is solid, one with it lets the grain of the paper through. */
  dark?(at: Touch): number;
  /** Filled once at this opacity, so it never darkens where it crosses itself. */
  alpha?: number;
  /** Without pressure, as from a mouse, both ends run out over this many widths. */
  taper: number;
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const ease = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const press = (p: number) => Math.sin((clamp(p) * Math.PI) / 2);
/** How the width follows the pressure; `give`: how much the nib yields. */
const yields = (give: number, p: number) => (1 - give + 2 * give * press(p)) / (1 - give + 2 * give * press(0.5));
/** A pencil held low lies on its side: broad and faint. */
const flat = (lean: number) => ease((lean - 42) / 24);

export const INKS: Record<Nib, Ink> = {
  fountain: { name: "Fountain pen", wide: ({ hard, speed }) => yields(0.62, hard) * (1 - 0.16 * clamp(speed / 2.2)), most: 1.4, taper: 2.5 },
  ball: { name: "Ballpoint", wide: ({ hard }) => yields(0.16, hard), most: 1.2, taper: 1 },
  pencil: { name: "Pencil", wide: ({ hard, lean }) => (0.62 + 0.5 * press(hard)) * (1 + 6 * flat(lean)), most: 8,
    dark: ({ hard, lean }) => (0.36 + 0.72 * press(hard)) * (1 - 0.5 * flat(lean)), taper: 1 },
  marker: { name: "Highlighter", wide: () => 1, most: 1, alpha: 0.35, taper: 0 },
};
/** What the pen can be; a highlighter is a tool of its own. */
export const PENS = (Object.keys(INKS) as Nib[]).filter((nib) => nib !== "marker");
