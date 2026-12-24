import { NOISE_SIDE, noise } from "./blueNoise.ts";

/**
 * The dither behind every dotted thing. A card's band and a meter are an ordered 8×8 Bayer matrix; the grain in the
 * ask field is blue noise. The tiles are drawn once at device pixels, so a dot never lands between two, and handed to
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

/** Draws the tiles for this screen, and again when the window moves to one with another pixel ratio. */
export function installDither(): void {
  const ratio = devicePixelRatio || 1;
  for (const [name, tile] of Object.entries(TILES)) document.documentElement.style.setProperty(`--dither-${name}`, mask(tile, ratio));
  matchMedia(`(resolution: ${ratio}dppx)`).addEventListener("change", installDither, { once: true });
}
