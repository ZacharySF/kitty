/**
 * Smoothed, variable-width ink for the Notes canvas (perfect-freehand style). A stroke's raw
 * samples are `[x, y, pressure]`; they are streamlined, given a radius from pressure (or from
 * speed when the device reports none), tapered at both ends and wrapped in one closed outline
 * that is filled once. The canvas and the SVG export trace the same outline.
 */
export type InkSample = readonly [number, number, number];
export type XY = [number, number];
export type FreehandOptions = {
  /** Diameter at medium pressure (0.5), in the points' units. */
  size: number;
  /** 0: uniform width; towards 1: pressure decides more of the width. */
  thinning?: number;
  /** 0: follow every sample; towards 1: the line lags behind and smooths jitter. */
  streamline?: number;
  /** Simulate pressure from speed (a mouse, or a device that reports a constant pressure). */
  simulatePressure?: boolean;
  /** Length of each tapered end, in the points' units (0: round ends). */
  taper?: number;
  /** The pen has lifted: the end tapers too. A live stroke keeps a round end under the pen. */
  finished?: boolean;
};
/** One streamlined sample with its radius and its distance along the stroke. */
export type StrokeSample = { x: number; y: number; r: number; d: number };

/**
 * Whether the samples carry real pressure. A mouse reports 0.5 while pressed (and some touch
 * screens 0 or 1) for every sample; a pen's readings vary.
 */
export function hasPressure(points: readonly InkSample[]): boolean {
  const first = points[0]?.[2];
  return points.some((p) => p[2] !== first) || (first !== undefined && first !== 0 && first !== 0.5 && first !== 1);
}

const easeOutQuad = (t: number) => t * (2 - t);
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
/** Light pressure still leaves a line; the curve flattens towards full pressure. */
const easePressure = (p: number) => Math.sin((Math.max(0, Math.min(1, p)) * Math.PI) / 2);

/** The radius for a pressure, normalised so that pressure 0.5 gives `size / 2`. */
export function pressureRadius(size: number, thinning: number, pressure: number): number {
  const width = (p: number) => 1 - thinning + 2 * thinning * easePressure(p);
  return Math.max(0.05, (size / 2) * (width(pressure) / width(0.5)));
}

/** Samples further apart than this are joined by a curve through their neighbours. */
const CURVE_STEP = 4;
/** The uniform Catmull-Rom curve from `b` to `c` (neighbours `a`, `d`) at `t`. */
function catmullRom(a: InkSample, b: InkSample, c: InkSample, d: InkSample, t: number): XY {
  const t2 = t * t, t3 = t2 * t;
  const axis = (i: 0 | 1) =>
    0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t2 + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t3);
  return [axis(0), axis(1)];
}
/** Streamlined samples with radii; the outline is built around these. */
export function strokeSamples(points: readonly InkSample[], options: FreehandOptions): StrokeSample[] {
  if (!points.length) return [];
  const { size, thinning = 0.6, streamline = 0.4, taper = 0, finished = true } = options;
  const simulate = options.simulatePressure ?? !hasPressure(points);
  const follow = 1 - Math.max(0, Math.min(0.95, streamline));
  const raw: { x: number; y: number; p: number; d: number }[] = [];
  let x = points[0][0], y = points[0][1], d = 0;
  // Simulated pressure starts light, so a quick flick begins thin, and builds up while slow.
  let pressure = simulate ? 0.35 : points[0][2];
  raw.push({ x, y, p: pressure, d });
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (gap < 1e-3) continue;
    // Sparse samples (WebKitGTK has no coalesced events; a quick flick) follow a curve through
    // their neighbours instead of a straight chord.
    const pieces = Math.min(16, Math.ceil(gap / CURVE_STEP));
    const before = points[Math.max(0, i - 2)], after = points[Math.min(points.length - 1, i + 1)];
    // Speed is distance per sample: slow strokes swell, fast ones thin out.
    const speed = Math.min(1, gap / Math.max(size, 1e-3));
    const target = simulate ? 1 - speed : b[2];
    const rate = simulate ? speed * 0.6 : 0.6;
    // Over a curved gap the line and the pressure move as far in all as over one sample.
    const pieceFollow = 1 - (1 - follow) ** (1 / pieces), pieceRate = 1 - (1 - rate) ** (1 / pieces);
    for (let k = 1; k <= pieces; k++) {
      const [cx, cy] = pieces === 1 ? [b[0], b[1]] : catmullRom(before, a, b, after, k / pieces);
      const last = finished && i === points.length - 1 && k === pieces;
      const nx = last ? cx : x + (cx - x) * pieceFollow;
      const ny = last ? cy : y + (cy - y) * pieceFollow;
      pressure += (target - pressure) * pieceRate;
      const step = Math.hypot(nx - x, ny - y);
      if (step < 1e-3) continue;
      x = nx; y = ny; d += step;
      raw.push({ x, y, p: pressure, d });
    }
  }
  const total = d;
  const start = taper > 0 ? Math.min(taper, total / 2) : 0;
  const end = taper > 0 && finished ? Math.min(taper, total / 2) : 0;
  // A stroke shorter than its two tapers tapers less, so a dot or a tick keeps its body.
  const depth = taper > 0 ? 0.88 * Math.min(1, total / (taper * 2)) : 0;
  return raw.map((s) => {
    let r = pressureRadius(size, thinning, s.p);
    if (start) r *= 1 - depth + depth * easeOutQuad(Math.min(1, s.d / start));
    if (end) r *= 1 - depth + depth * easeOutCubic(Math.min(1, (total - s.d) / end));
    return { x: s.x, y: s.y, r, d: s.d };
  });
}

function circle(x: number, y: number, r: number, steps = 16): XY[] {
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r] as XY;
  });
}
const rotate = (vx: number, vy: number, angle: number): XY => {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [vx * c - vy * s, vx * s + vy * c];
};

/**
 * The closed outline of a stroke: the left edge, a round cap at the end, the right edge back and
 * a round cap at the start. Sharp turns get a round joint, so the fill never shows a notch.
 * One sample (a tap) is a dot.
 */
export function strokeOutline(points: readonly InkSample[], options: FreehandOptions): XY[] {
  const samples = strokeSamples(points, options);
  if (!samples.length) return [];
  if (samples.length === 1)
    return circle(samples[0].x, samples[0].y, pressureRadius(options.size, options.thinning ?? 0.6, points[0][2]));
  const left: XY[] = [], right: XY[] = [];
  const n = samples.length;
  let dx = 1, dy = 0;
  const unit = (ax: number, ay: number): XY | null => {
    const length = Math.hypot(ax, ay);
    return length > 1e-6 ? [ax / length, ay / length] : null;
  };
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(n - 1, i + 1)], s = samples[i];
    const direction = unit(b.x - a.x, b.y - a.y);
    if (direction) [dx, dy] = direction;
    if (i > 0 && i < n - 1) {
      const into = unit(s.x - a.x, s.y - a.y), out = unit(b.x - s.x, b.y - s.y);
      if (into && out && into[0] * out[0] + into[1] * out[1] < -0.3) {
        // A hairpin: wrap both edges around the turn instead of crossing them.
        const ox = -into[1] * s.r, oy = into[0] * s.r;
        for (let k = 0; k <= 8; k++) {
          const t = k / 8;
          const l = rotate(ox, oy, -Math.PI * t), r = rotate(-ox, -oy, Math.PI * t);
          left.push([s.x + l[0], s.y + l[1]]);
          right.push([s.x + r[0], s.y + r[1]]);
        }
        continue;
      }
    }
    const px = -dy * s.r, py = dx * s.r;
    left.push([s.x + px, s.y + py]);
    right.push([s.x - px, s.y - py]);
  }
  const cap = (s: StrokeSample, vx: number, vy: number): XY[] =>
    Array.from({ length: 7 }, (_, k) => {
      const [rx, ry] = rotate(vx, vy, -Math.PI * ((k + 1) / 8));
      return [s.x + rx, s.y + ry] as XY;
    });
  const first = samples[0], last = samples[n - 1];
  const head = unit(samples[1].x - first.x, samples[1].y - first.y) ?? [1, 0];
  const tail = unit(last.x - samples[n - 2].x, last.y - samples[n - 2].y) ?? [1, 0];
  return [
    ...left,
    ...cap(last, -tail[1] * last.r, tail[0] * last.r),
    ...right.reverse(),
    ...cap(first, head[1] * first.r, -head[0] * first.r),
  ];
}

const mid = (a: XY, b: XY): XY => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const r2 = (v: number) => Math.round(v * 100) / 100;

/** The outline as an SVG path: quadratic curves through the midpoints, closed. */
export function outlinePath(outline: readonly XY[], dx = 0, dy = 0): string {
  if (outline.length < 3) return "";
  const m = outline.length;
  const start = mid(outline[m - 1], outline[0]);
  let path = `M${r2(start[0] + dx)} ${r2(start[1] + dy)}`;
  for (let i = 0; i < m; i++) {
    const p = outline[i], q = mid(p, outline[(i + 1) % m]);
    path += `Q${r2(p[0] + dx)} ${r2(p[1] + dy)} ${r2(q[0] + dx)} ${r2(q[1] + dy)}`;
  }
  return `${path}Z`;
}

/** The same curves on a canvas path (begun by the caller, filled by the caller). */
export function traceOutline(ctx: Pick<CanvasRenderingContext2D, "moveTo" | "quadraticCurveTo" | "closePath">, outline: readonly XY[], dx = 0, dy = 0) {
  const m = outline.length;
  if (m < 3) return;
  const start = mid(outline[m - 1], outline[0]);
  ctx.moveTo(start[0] + dx, start[1] + dy);
  for (let i = 0; i < m; i++) {
    const p = outline[i], q = mid(p, outline[(i + 1) % m]);
    ctx.quadraticCurveTo(p[0] + dx, p[1] + dy, q[0] + dx, q[1] + dy);
  }
  ctx.closePath();
}
