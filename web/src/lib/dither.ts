import { NOISE_SIDE, noise } from "./blueNoise.ts";

/**
 * The dither behind every dotted thing. A card's band and a meter are an ordered 8×8 Bayer matrix; the grain in the
 * ask field is blue noise; the calendar's bands thin out on the same matrix as a card's. The tiles are drawn once at device pixels, so a dot never lands between two, and handed to
 * CSS as ready-made `mask` values on <html> (`--dither-band` and so on, used in styles.css): a theme only ever colours them.
 */
const SIDE = 8;
/** Device pixels to a dot. */
const DOT = 2;

const THRESHOLDS: number[][] = (() => {
  let matrix = [[0]];
  while (matrix.length < SIDE) {
    const quarter = (add: number) => matrix.map((row) => row.map((value) => value * 4 + add));
    const [a, b, c, d] = [quarter(0), quarter(2), quarter(3), quarter(1)];
    matrix = [...a.map((row, y) => [...row, ...b[y]]), ...c.map((row, y) => [...row, ...d[y]])];
  }
  return matrix.map((row) => row.map((value) => (value + 0.5) / SIDE ** 2));
})();

/** The two patterns: a cell is drawn when its threshold (0–1) is under the density asked for. */
export const PATTERNS = {
  ordered: { side: SIDE, at: (x: number, y: number) => THRESHOLDS[y % SIDE][x % SIDE] },
  grain: { side: NOISE_SIDE, at: (x: number, y: number) => (noise[(y % NOISE_SIDE) * NOISE_SIDE + (x % NOISE_SIDE)] + 0.5) / 256 },
};

/** Which cells of each row are drawn; `density` gives the share for a row, from 0 at the top to 1 at the foot. */
export function cells(pattern: keyof typeof PATTERNS, rows: number, density: (at: number) => number): boolean[][] {
  const { side, at } = PATTERNS[pattern];
  return Array.from({ length: rows }, (_, y) => {
    const share = density((y + 0.5) / rows);
    return Array.from({ length: side }, (_, x) => at(x, y) < share);
  });
}

type Tile = { pattern: keyof typeof PATTERNS; /** CSS pixels; left out, a square tile that repeats both ways. */ height?: number; density: (at: number) => number };
const TILES: Record<string, Tile> = {
  /** A card's band: solid at the foot, gone at the top. */
  band: { pattern: "ordered", height: 34, density: (at) => 1.15 * at ** 1.6 },
  /** A meter's fill, a switch's track. */
  half: { pattern: "ordered", density: () => 0.5 },
  /** The faintest grain. */
  grain: { pattern: "grain", density: () => 0.17 },
};

function mask({ pattern, height, density }: Tile, ratio: number): string {
  const { side } = PATTERNS[pattern];
  const rows = height ? Math.max(1, Math.round((height * ratio) / DOT)) : side;
  const canvas = Object.assign(document.createElement("canvas"), { width: side * DOT, height: rows * DOT });
  const pen = canvas.getContext("2d");
  if (!pen) return "none";
  cells(pattern, rows, density).forEach((row, y) => row.forEach((on, x) => { if (on) pen.fillRect(x * DOT, y * DOT, DOT, DOT); }));
  const size = `${(side * DOT) / ratio}px ${(rows * DOT) / ratio}px`;
  return `url(${canvas.toDataURL()}) left bottom / ${size} ${height ? "repeat-x" : "repeat"}`;
}

/** `css`: the tile as a `background`, beginning at the element's top left corner. */
export type Fade = { canvas: HTMLCanvasElement; readonly css: string };
const fades = new Map<string, Fade>();
/**
 * A band `height` px high in `color`: solid for its first `solid` px, then thinning out to nothing at its end. One tile
 * as wide as the matrix, repeated along the band; kept, so each height and colour is drawn once.
 */
export function fade(height: number, solid: number, color: string, ratio = devicePixelRatio || 1): Fade {
  const rows = Math.max(1, Math.round((height * ratio) / DOT)), firm = Math.min(rows, Math.ceil((solid * ratio) / DOT)), loose = rows - firm;
  const key = `${rows} ${firm} ${color} ${ratio}`, kept = fades.get(key);
  if (kept) return kept;
  const canvas = Object.assign(document.createElement("canvas"), { width: SIDE * DOT, height: rows * DOT }), pen = canvas.getContext("2d");
  if (pen) {
    pen.fillStyle = color;
    pen.fillRect(0, 0, canvas.width, firm * DOT);
    cells("ordered", loose, (at) => 1 - (at * loose + 0.5) / (loose + 1)).forEach((row, y) =>
      row.forEach((on, x) => { if (on) pen.fillRect(x * DOT, (firm + y) * DOT, DOT, DOT); }));
  }
  // Only an element needs it written out; a zoom draws hundreds of heights straight from the canvas.
  let css: string | undefined;
  const drawn: Fade = { canvas, get css() { return (css ??= `url(${canvas.toDataURL()}) 0 0 / ${(SIDE * DOT) / ratio}px ${(rows * DOT) / ratio}px repeat-x`); } };
  // A zoom and a drag ask for many heights: what is no longer in sight is drawn again when it is needed.
  if (fades.size > 600) fades.clear();
  fades.set(key, drawn);
  return drawn;
}

/** Draws the tiles for this screen, and again when the window moves to one with another pixel ratio. */
export function installDither(): void {
  const ratio = devicePixelRatio || 1;
  for (const [name, tile] of Object.entries(TILES)) document.documentElement.style.setProperty(`--dither-${name}`, mask(tile, ratio));
  matchMedia(`(resolution: ${ratio}dppx)`).addEventListener("change", installDither, { once: true });
}
