/**
 * The night sky behind every page (Art.svelte), kept pure so it can be tested: where its stars fall, how bright they
 * are and what they're tinted, the Milky Way (a faint band of dust and tiny stars from low left to high right), how
 * the sky drifts, and when a shooting star crosses it. Positions are in the dots the sky is painted in (`dotGrid`),
 * from the window's top left.
 *
 * Everything is drawn in one dither: a dot lights wherever its strength beats `dust`, one hashed threshold per dot
 * (white noise, so faint dust never repeats as a tile or bands); the band, its tints, its tiny stars and the bright
 * stars' halos all draw from it. The stars themselves are single square points.
 *
 * Stars are placed per `SKY_CELL`-dot cell, each cell from its own seeded random stream: none to three stars at random
 * spots, so the sky is irregular rather than a lattice, the same every time, and a resize only adds or drops whole
 * cells at the edges (a star never jumps).
 *
 * The sky drifts in three depths (`depthOf`): the band and the faint stars are far and hold still, brighter stars
 * are nearer and slide left, the nearest fastest (`DRIFT`). A moving depth is painted once as a strip that repeats
 * every `driftLoop` period, so sliding it one dot at a time and wrapping round never shows a seam.
 */

/** A star: centre (`x`, `y`) in CSS px, brightness `a` (0–1), `tint` 0 ink, 1 the main colour, 2 the
 * chat colour, and `halo` the radius of its soft glow (0 for none; only the few bright ones have one). */
export type Star = { x: number; y: number; a: number; tint: 0 | 1 | 2; halo: number };

/** Dots per placement cell. */
export const SKY_CELL = 80;

/** The sky everyone sees unless a caller picks another. */
export const SKY_SEED = 0x5eed;

/**
 * The grid the sky is painted on for a canvas of `W` × `H` device pixels at screen scale `ratio`: each dot is `k`
 * whole device pixels square (the scale rounded, at least 1) and the grid is `w` × `h` dots, just covering the canvas.
 * Stretching one-CSS-pixel dots by a fractional scale would mix 1- and 2-pixel dots into stripes and blotches.
 */
export function dotGrid(W: number, H: number, ratio: number): { k: number; w: number; h: number } {
  const k = Math.max(1, Math.round(ratio));
  return { k, w: Math.ceil(W / k), h: Math.ceil(H / k) };
}

/** The chance a cell holds 0, 1, 2 or 3 stars (about one star per cell: ~160 per megapixel). */
const COUNTS = [0.35, 0.35, 0.2, 0.1];
/** The share of stars that are bright and haloed. */
const BRIGHT = 0.025;

/** A small fast PRNG (mulberry32): a stream of floats in [0, 1) from a 32-bit seed. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One seed per cell, so every cell's stars are its own. */
function cellSeed(seed: number, i: number, j: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (i + 0x632be5ab), 0xc2b2ae35);
  h = Math.imul(h ^ (j + 0x27d4eb2f), 0x165667b1);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Every star in a `width` × `height` window. */
export function stars(width: number, height: number, seed = SKY_SEED): Star[] {
  const out: Star[] = [];
  for (let j = 0; j * SKY_CELL < height; j++)
    for (let i = 0; i * SKY_CELL < width; i++) {
      const next = rng(cellSeed(seed, i, j));
      let roll = next();
      let n = 0;
      while (n < COUNTS.length - 1 && roll >= COUNTS[n]) roll -= COUNTS[n++];
      for (let k = 0; k < n; k++) {
        const x = (i + next()) * SKY_CELL;
        const y = (j + next()) * SKY_CELL;
        const m = next();
        const u = next();
        const t = next();
        const tint = t < 0.5 ? 0 : t < 0.8 ? 1 : 2;
        // drawn from the stream whether or not the star is kept, so a cell's stars never depend on the window
        if (x >= width || y >= height) continue;
        if (m >= 1 - BRIGHT) out.push({ x, y, a: 0.75 + 0.25 * u, tint, halo: 4 + 4 * u });
        else out.push({ x, y, a: 0.22 + 0.6 * u ** 2.2, tint, halo: 0 });
      }
    }
  return out;
}

/**
 * The glows' dither threshold at a CSS pixel, 0 ≤ t < 1: hashed per pixel (white noise), so the sparse dust a faint
 * glow dithers into never repeats as a tile the way an 8×8 Bayer or 64×64 blue-noise matrix does at low densities.
 */
export function dust(x: number, y: number, seed = SKY_SEED): number {
  return cellSeed(seed ^ 0x2545f491, x, y) / 4294967296;
}

export type Rgb = readonly [number, number, number];
/** The colours the sky is painted in: the ground, star ink, the main colour and the chat colour. */
export type SkyColours = { ground: Rgb; ink: Rgb; accent: Rgb; chat: Rgb };
/** The colours Saturn and the black hole are painted in: the sky's ground and ink, and the look's sweep (its a1, a2
 * and a3), so picking another look recolours them whatever accent and chat colour are picked. */
export type LookColours = { ground: Rgb; ink: Rgb; sweep: readonly [Rgb, Rgb, Rgb] };

/** How far away a star is: 0 far (painted with the band, holds still), 1 middle, 2 near. Brighter is nearer. */
export function depthOf(s: Star): 0 | 1 | 2 {
  if (s.halo || s.a >= 0.6) return 2;
  return s.a >= 0.35 ? 1 : 0;
}

/** CSS px a second each depth slides left: the far sky holds, nearer stars faster. */
export const DRIFT = [0, 1.2, 3] as const;

/** How long one twinkle (a slow fade out and back in) takes, in ms. */
export const TWINKLE = { minPeriod: 5_000, maxPeriod: 11_000 } as const;
/** The chance a star twinkles, by depth: the faint far ones never (too faint to see fade), the bright near ones most. */
const TWINKLES = [0, 0.18, 0.42] as const;
/** How many beats a depth's twinkling stars share out, a few stars scattered across the sky to each. */
export const BEATS = 8;

/**
 * Twinkle: a star that slowly fades out and back in, once every `period` ms, starting `delay` ms (≤ 0) into its
 * cycle, dimming to `low` of its brightness at the bottom. A seeded few of the brighter stars twinkle, keyed to where
 * the star is, so the same stars always do; none while the sky holds `still`. Each takes one of its depth's `BEATS`
 * beats (`beat`), each beat its own period and phase: a beat is one animation for all its stars, so the sky runs a
 * handful of animations rather than one per star, and the few stars on a beat lie far apart.
 */
export type Twinkle = { beat: number; period: number; delay: number; low: number };

export function twinkleOf(s: Star, still: boolean, seed = SKY_SEED): Twinkle | null {
  if (still) return null;
  const depth = depthOf(s);
  const pick = rng(cellSeed(seed ^ 0x7a1e5, Math.floor(s.x * 64), Math.floor(s.y * 64)));
  if (pick() >= TWINKLES[depth]) return null;
  const beat = Math.floor(pick() * BEATS);
  const next = rng(cellSeed(seed ^ 0xbea75, beat, depth));
  const period = TWINKLE.minPeriod + next() * (TWINKLE.maxPeriod - TWINKLE.minPeriod);
  return { beat, period, delay: -next() * period, low: 0.1 + 0.2 * next() };
}

/**
 * How a moving depth loops for a window `dots` wide, its dots `k` device px square at screen scale `ratio`: the strip
 * repeats every `period` dots (whole star cells, at least the window, so no star shows twice), and slides that far in
 * `steps` steps of one dot each, `shift` CSS px in all, taking `seconds`. Then it starts over, looking the same.
 */
export function driftLoop(dots: number, k: number, ratio: number, depth: 1 | 2): { period: number; steps: number; shift: number; seconds: number } {
  const period = Math.max(1, Math.ceil(dots / SKY_CELL)) * SKY_CELL;
  const shift = (period * k) / ratio;
  return { period, steps: period, shift, seconds: shift / DRIFT[depth] };
}

/** Lays `col` at strength `a` over the dot at `p` (a byte offset), see-through or not. */
function lay(d: Uint8ClampedArray, p: number, col: Rgb, a: number) {
  const under = d[p + 3] / 255;
  const out = a + under * (1 - a);
  if (out <= 0) return;
  for (let ch = 0; ch < 3; ch++) d[p + ch] = (col[ch] * a + d[p + ch] * under * (1 - a)) / out;
  d[p + 3] = out * 255;
}

/** A star moved (`ox`, `oy`) dots in a `w` × `h` buffer: a point, the bright ones a small cross in a dithered halo. */
function drawStar(d: Uint8ClampedArray, w: number, h: number, s: Star, ox: number, oy: number, col: Rgb) {
  const x = Math.floor(s.x) + ox;
  const y = Math.floor(s.y) + oy;
  const dot = (i: number, j: number, a: number) => {
    if (i >= 0 && j >= 0 && i < w && j < h) lay(d, (j * w + i) * 4, col, a);
  };
  if (s.halo) {
    const R = Math.ceil(s.halo);
    // the halo thins out from the star; its threshold is keyed to the star, so a repeated star repeats exactly
    for (let j = -R; j <= R; j++)
      for (let i = -R; i <= R; i++) {
        const q = (i * i + j * j) / (s.halo * s.halo);
        if (q < 1 && HALO * (1 - q) ** 2 > dust(Math.floor(s.x) + i, Math.floor(s.y) + j, 7)) dot(x + i, y + j, HALO_DOT * s.a);
      }
    dot(x + 1, y, 0.55 * s.a);
    dot(x - 1, y, 0.55 * s.a);
    dot(x, y + 1, 0.55 * s.a);
    dot(x, y - 1, 0.55 * s.a);
  }
  dot(x, y, s.a);
}

/** a halo's dot density at the star and how strongly its dots show */
const HALO = 0.6;
const HALO_DOT = 0.5;

/** Smooth value noise around 0.5 at (`x`, `y`) in lattice units, `oct` octaves, from `dust`. */
function fbm(x: number, y: number, seed: number, oct: number) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    const X = x * f;
    const Y = y * f;
    const xi = Math.floor(X);
    const yi = Math.floor(Y);
    const u = X - xi;
    const v = Y - yi;
    const su = u * u * (3 - 2 * u);
    const sv = v * v * (3 - 2 * v);
    const s = seed + o * 101;
    const a = dust(xi, yi, s);
    const b = dust(xi + 1, yi, s);
    const c = dust(xi, yi + 1, s);
    const e = dust(xi + 1, yi + 1, s);
    sum += amp * (a + (b - a) * su + (c - a) * sv + (a - b - c + e) * su * sv);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/**
 * The Milky Way's slow clumps at (`x`, `y`) in dots: 0 where its dust thins, 1 where it gathers, changing over a few
 * hundred.
 */
export const clumpAt = (x: number, y: number, seed: number) => smooth(0.25, 0.8, fbm(x / 140, y / 140, seed, 4));

/** How strongly a band dust dot shows, and a band tiny star at its faintest. */
const BAND_DOT = 0.24;
/** Dots between samples of the band's slow clumps and dark rift, which are filled in between. */
const COARSE = 4;

/**
 * The far sky, opaque, `w` × `h` dots: the ground, the Milky Way across it from low left to high right (its dust in the
 * chat colour toward the top left edge and the main colour toward the bottom right, dithered across the middle so
 * no line divides them, clumped and split by a faint dark rift, sprinkled with tiny stars), and the faint stars.
 */
export function paintBand(w: number, h: number, c: SkyColours, seed = SKY_SEED): Uint8ClampedArray<ArrayBuffer> {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < d.length; p += 4) {
    d[p] = c.ground[0];
    d[p + 1] = c.ground[1];
    d[p + 2] = c.ground[2];
    d[p + 3] = 255;
  }
  const y0 = h * 0.95;
  const dx = w;
  const dy = -h * 0.9;
  const len = Math.hypot(dx, dy) || 1;
  const spread = 0.13 * Math.min(w, h) + 0.045 * Math.max(w, h);
  const upper = mix(c.ink, c.chat, 0.65);
  const lower = mix(c.ink, c.accent, 0.52);
  // the clumps and the rift change over hundreds of dots: sample them on a coarse grid and blend
  const cw = Math.ceil(w / COARSE) + 2;
  const ch = Math.ceil(h / COARSE) + 2;
  const clumps = new Float32Array(cw * ch);
  const lanes = new Float32Array(cw * ch);
  for (let j = 0; j < ch; j++)
    for (let i = 0; i < cw; i++) {
      const x = i * COARSE;
      const y = j * COARSE;
      const along = (x * dx + (y - y0) * dy) / len;
      const across = (x * dy - (y - y0) * dx) / len;
      clumps[j * cw + i] = clumpAt(x, y, seed + 22);
      lanes[j * cw + i] = Math.exp(-(((across + 0.12 * spread) / (0.22 * spread)) ** 2)) * smooth(0.4, 0.62, fbm(along / 260, across / 90, seed + 21, 3));
    }
  const sample = (g: Float32Array, x: number, y: number) => {
    const i = Math.floor(x / COARSE);
    const j = Math.floor(y / COARSE);
    const u = x / COARSE - i;
    const v = y / COARSE - j;
    const p = j * cw + i;
    return g[p] * (1 - u) * (1 - v) + g[p + 1] * u * (1 - v) + g[p + cw] * (1 - u) * v + g[p + cw + 1] * u * v;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const across = (x * dy - (y - y0) * dx) / len;
      const g = Math.exp(-((across / spread) ** 2));
      if (g < 0.02) continue;
      const clump = sample(clumps, x, y);
      const rift = sample(lanes, x, y);
      const t = dust(x, y, seed + 23);
      const p = (y * w + x) * 4;
      if (g * (0.05 + 0.17 * clump) * (1 - 0.75 * rift) > t) {
        // the tint: chat above the middle line, main below, mixed in the same dither across the middle
        const toChat = 1 - smooth(-0.7 * spread, 0.7 * spread, across);
        lay(d, p, dust(x, y, seed + 25) < toChat ? upper : lower, BAND_DOT);
      } else if (t > 1 - (0.004 + 0.014 * clump) * g * (1 - rift)) lay(d, p, c.ink, 0.35 + 0.5 * dust(x, y, seed + 24));
    }
  const tints = [c.ink, c.accent, c.chat];
  for (const s of stars(w, h, seed)) if (depthOf(s) === 0) drawStar(d, w, h, s, 0, 0, tints[s.tint]);
  return d;
}

/**
 * One moving depth's stars on a see-through strip `period + extra` dots wide and `h` tall: the stars of a
 * `period`-wide sky, each drawn again a period to its left and right, so the strip repeats exactly every period.
 * Unless the sky holds `still`, its twinkling stars are left out: they are drawn as sprites (`twinkleSprites`).
 */
export function paintStars(period: number, extra: number, h: number, depth: 1 | 2, c: SkyColours, seed = SKY_SEED, still = true): Uint8ClampedArray<ArrayBuffer> {
  const w = period + extra;
  const d = new Uint8ClampedArray(w * h * 4);
  const tints = [c.ink, c.accent, c.chat];
  for (const s of stars(period, h, seed)) {
    if (depthOf(s) !== depth || twinkleOf(s, still, seed)) continue;
    for (let ox = -period; ox < w; ox += period) drawStar(d, w, h, s, ox, 0, tints[s.tint]);
  }
  return d;
}

/**
 * The twinkling stars of one moving depth's strip (see `paintStars`), each as its own small see-through sprite `w` × `h`
 * dots at (`x`, `y`) on the strip, once for every place the strip shows the star, so each can fade on its own
 * `twinkle` while sliding with its layer.
 */
export function twinkleSprites(period: number, extra: number, h: number, depth: 1 | 2, c: SkyColours, still: boolean, seed = SKY_SEED): { x: number; y: number; w: number; h: number; d: Uint8ClampedArray<ArrayBuffer>; twinkle: Twinkle }[] {
  const W = period + extra;
  const tints = [c.ink, c.accent, c.chat];
  const out = [];
  for (const s of stars(period, h, seed)) {
    const twinkle = depthOf(s) === depth && twinkleOf(s, still, seed);
    if (!twinkle) continue;
    const R = s.halo ? Math.ceil(s.halo) : 0;
    const size = 2 * R + 1;
    const x0 = Math.floor(s.x) - R;
    const y0 = Math.floor(s.y) - R;
    for (let ox = -period; ox < W; ox += period) {
      if (x0 + ox + size <= 0 || x0 + ox >= W) continue;
      const d = new Uint8ClampedArray(size * size * 4);
      drawStar(d, size, size, s, -x0, -y0, tints[s.tint]);
      out.push({ x: x0 + ox, y: y0, w: size, h: size, d, twinkle });
    }
  }
  return out;
}

/** How often a shooting star crosses: a wait drawn between these, in ms (one every sixteen seconds or so). */
export const SHOOTING = { minWait: 8_000, maxWait: 25_000 } as const;

/**
 * Shooting star `n` of the sky seeded `seed`: it starts `wait` ms after the one before (or after the sky appears),
 * at (`x`, `y`) as shares of the window's width and height, high in the sky, and travels (`dx`, `dy`) (shares of the
 * window's width, falling, from either side) in `ms`.
 */
export function shootingStar(seed: number, n: number): { wait: number; x: number; y: number; dx: number; dy: number; ms: number } {
  const next = rng(cellSeed(seed ^ 0x5f3759df, n, 0x51ee7));
  const wait = SHOOTING.minWait + next() * (SHOOTING.maxWait - SHOOTING.minWait);
  const x = 0.1 + 0.8 * next();
  const y = 0.04 + 0.41 * next();
  const side = next() < 0.5 ? -1 : 1;
  const angle = ((12 + 23 * next()) * Math.PI) / 180;
  const travel = 0.18 + 0.14 * next();
  const ms = 600 + 500 * next();
  return { wait, x, y, dx: side * Math.cos(angle) * travel, dy: Math.sin(angle) * travel, ms };
}

/** The colour shooting star `n` is drawn in: the theme's accent and its chat colour by turns. */
export function shootingInk(n: number, c: SkyColours): Rgb {
  return n % 2 === 0 ? c.accent : c.chat;
}

/**
 * A shooting star's streak, `length` dots long along (`ux`, `uy`) (a unit vector, the way it flies), on a see-through
 * sprite `w` × `h` dots: dithered dots thickening from nothing at the tail to two dots wide behind the head, a small
 * cross. `head` is where the head is in the sprite.
 */
export function paintStreak(ux: number, uy: number, length: number, ink: Rgb): { w: number; h: number; d: Uint8ClampedArray<ArrayBuffer>; head: [number, number] } {
  const pad = 2;
  const w = Math.ceil(Math.abs(ux) * length) + 2 * pad + 1;
  const h = Math.ceil(Math.abs(uy) * length) + 2 * pad + 1;
  const tx = ux < 0 ? w - 1 - pad : pad;
  const ty = uy < 0 ? h - 1 - pad : pad;
  const d = new Uint8ClampedArray(w * h * 4);
  const dot = (x: number, y: number, a: number) => {
    if (x >= 0 && y >= 0 && x < w && y < h) lay(d, (y * w + x) * 4, ink, a);
  };
  // the second dot of the wide part sits beside the line, on the side away from the way it falls
  const sx = Math.abs(uy) > Math.abs(ux) ? 1 : 0;
  const sy = 1 - sx;
  for (let i = 0; i <= length; i++) {
    const f = i / length;
    const x = Math.round(tx + ux * i);
    const y = Math.round(ty + uy * i);
    if (f ** 0.9 > dust(i, 0, 31)) dot(x, y, 0.35 + 0.65 * f);
    if (f > 0.55 && (f - 0.55) * 2.2 > dust(i, 1, 31)) dot(x - sx, y - sy, 0.25 + 0.5 * f);
  }
  const hx = Math.round(tx + ux * length);
  const hy = Math.round(ty + uy * length);
  dot(hx + 1, hy, 0.6);
  dot(hx - 1, hy, 0.6);
  dot(hx, hy + 1, 0.6);
  dot(hx, hy - 1, 0.6);
  dot(hx, hy, 1);
  return { w, h, d, head: [hx, hy] };
}

/** How often a comet comes: a wait drawn between these, in ms (one every minute and a half or so). */
export const COMET = { minWait: 60_000, maxWait: 120_000 } as const;

/**
 * Comet `n` of the sky seeded `seed`: it comes `wait` ms after the one before (or after the sky appears), its head
 * starting at (`x`, `y`) as shares of the window's width and height, and over `ms` travels (`dx`, `dy`) (shares of the
 * width, mostly across, from either side) on a gentle arc that sags `bend` (a share of the width, either way) off the
 * straight line at its middle (`cometAt`).
 */
export type Comet = { wait: number; x: number; y: number; dx: number; dy: number; bend: number; ms: number };

export function comet(seed: number, n: number): Comet {
  const next = rng(cellSeed(seed ^ 0x0c0e7a11, n, 0xc0e7));
  const wait = COMET.minWait + next() * (COMET.maxWait - COMET.minWait);
  const side = next() < 0.5 ? -1 : 1;
  const travel = 0.22 + 0.16 * next();
  const angle = ((-8 + 26 * next()) * Math.PI) / 180;
  // the way it heads turns by `turn` from start to end: 2·atan(4·bend / travel)
  const turn = ((8 + 20 * next()) * Math.PI) / 180;
  const bend = (next() < 0.5 ? -1 : 1) * ((travel * Math.tan(turn / 2)) / 4);
  const dx = side * Math.cos(angle) * travel;
  const room = 0.9 - Math.abs(dx) - 0.06;
  const x = side > 0 ? 0.05 + room * next() : 0.95 - room * next();
  const y = 0.15 + 0.27 * next();
  const ms = 7_000 + 4_000 * next();
  return { wait, x, y, dx, dy: Math.sin(angle) * travel, bend, ms };
}

/** Where comet `c`'s head is `t` (0 to 1) of the way through its flight, from where it started, in shares of the width. */
export function cometAt(c: Comet, t: number): [number, number] {
  const span = Math.hypot(c.dx, c.dy);
  const sag = 4 * c.bend * t * (1 - t);
  return [c.dx * t - (c.dy / span) * sag, c.dy * t + (c.dx / span) * sag];
}

/**
 * A comet flying along (`ux`, `uy`) (a unit vector), on a see-through sprite `w` × `h` dots: a white nucleus in a
 * dithered glowing coma at `head`, and behind it two tails about `length` dots long, thinning and fading away from it:
 * a narrow straight ion tail and a broader dust tail that curves off to one side, one in the theme's accent and the
 * other in its chat colour, swapping by turns (`n`).
 */
export function paintComet(ux: number, uy: number, length: number, c: SkyColours, n: number): { w: number; h: number; d: Uint8ClampedArray<ArrayBuffer>; head: [number, number] } {
  const ion = n % 2 === 0 ? c.chat : c.accent;
  const dustInk = n % 2 === 0 ? c.accent : c.chat;
  const coma = mix(c.ink, c.accent, 0.25);
  // across the tails, the side the dust tail curves to
  const [px, py] = [-uy, ux];
  const curl = n % 4 < 2 ? 1 : -1;
  const COMA = 8;
  const spread = 0.34 * length;
  // the sprite: round the head, and back along the tail as far as it reaches either side
  const xs = [COMA, -COMA, -ux * length + px * spread, -ux * length - px * spread];
  const ys = [COMA, -COMA, -uy * length + py * spread, -uy * length - py * spread];
  const x0 = Math.floor(Math.min(...xs)) - 1;
  const y0 = Math.floor(Math.min(...ys)) - 1;
  const w = Math.ceil(Math.max(...xs)) - x0 + 2;
  const h = Math.ceil(Math.max(...ys)) - y0 + 2;
  const hx = -x0;
  const hy = -y0;
  const d = new Uint8ClampedArray(w * h * 4);
  const seed = 0xc03e7 + n;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const rx = x - hx;
      const ry = y - hy;
      const back = -(rx * ux + ry * uy);
      const across = rx * px + ry * py;
      const p = (y * w + x) * 4;
      const f = back / length;
      if (f > 0 && f < 1) {
        // the dust tail: broad, curving away, fading slowly; the ion tail: narrow, straight, fading fast
        const off = curl * 0.2 * length * f * f;
        const dw = 1.5 + 0.14 * length * f;
        const dd = 0.7 * Math.exp(-(((across - off) / dw) ** 2)) * (1 - f) ** 1.5 * smooth(0, 0.06, f);
        if (dd > dust(x, y, seed)) lay(d, p, dustInk, 0.4 + 0.55 * (1 - f));
        const iw = 0.7 + 0.035 * length * f;
        const id = 0.95 * Math.exp(-((across / iw) ** 2)) * (1 - f) ** 1.2;
        if (id > dust(x, y, seed + 1)) lay(d, p, ion, 0.45 + 0.55 * (1 - f));
      }
      const r = Math.hypot(rx, ry);
      if (r <= COMA && 0.95 * Math.exp(-((r / 2.8) ** 2)) + 0.35 * Math.exp(-((r / 5.5) ** 2)) > dust(x, y, seed + 2)) lay(d, p, coma, 0.55 + 0.45 * (1 - r / COMA));
    }
  // the nucleus: a bright cross
  const at = (x: number, y: number, a: number) => lay(d, ((hy + y) * w + hx + x) * 4, c.ink, a);
  at(1, 0, 0.7);
  at(-1, 0, 0.7);
  at(0, 1, 0.7);
  at(0, -1, 0.7);
  d.set([c.ink[0], c.ink[1], c.ink[2], 255], (hy * w + hx) * 4);
  return { w, h, d, head: [hx, hy] };
}
