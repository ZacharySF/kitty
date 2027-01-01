import type { canvas } from "../cover/cover.svelte";
import { smooth } from "../colour";

/** One of the wall's marker drawings: where it stands in the window (1536 x 830), its size there, and itself, `1` drawn, `0.4` as far as the pen has come. */
export type Chalk = { left: number; top: number; width: number; height: number; draw(pen: CanvasRenderingContext2D, far: number): void; pixels: { width: number; height: number } };

/** On the cover, `[x0, y0, x1, y1]` in the 1536 px grid, how large in the window, and where. In the order they begin. */
const DRAWINGS: readonly [box: readonly [number, number, number, number], size: number, left: number, top: number][] = [
  [[1118, 8, 1342, 198], 1, 1228, 92], // circles
  [[0, 762, 182, 1012], 1, 58, 526], // an arch
  [[922, 0, 1092, 178], 1, 1262, 392], // a bunny
  [[243, 42, 548, 170], 1, 150, 448], // 704
  [[703, 38, 902, 168], 1, 330, 668], // grass
  [[26, 22, 252, 198], 1, 92, 92], // a star
  [[574, 0, 692, 120], 1, 640, 672], // eyes
  [[1438, 78, 1536, 540], 0.65, 1446, 470], // a sword
  [[108, 596, 178, 654], 1.3, 452, 238], // a little star
];

/** The mean of what is round each pixel, `reach` to every side. */
function mean(of: Float32Array, width: number, height: number, reach: number): Float32Array {
  let from = of;
  for (const [step, line, length, lines] of [[1, width, width, height], [width, 1, height, width]]) {
    const to = new Float32Array(of.length);
    for (let n = 0; n < lines; n += 1) {
      let sum = 0;
      for (let i = -reach; i < length; i += 1) {
        if (i + reach < length) sum += from[n * line + (i + reach) * step];
        if (i - reach > 0) sum -= from[n * line + (i - reach - 1) * step];
        if (i >= 0) to[n * line + i * step] = sum / (2 * reach + 1);
      }
    }
    from = to;
  }
  return from;
}

/** The pixels that hang together where `on`, one list for each lot. */
function lots(on: Uint8Array, width: number): number[][] {
  const seen = new Uint8Array(on.length), all: number[][] = [];
  for (let start = 0; start < on.length; start += 1) {
    if (!on[start] || seen[start]) continue;
    const lot = [start];
    seen[start] = 1;
    for (let i = 0; i < lot.length; i += 1)
      for (const [next] of beside(lot[i], width, on.length))
        if (on[next] && !seen[next]) lot.push(next), (seen[next] = 1);
    all.push(lot);
  }
  return all;
}
function* beside(at: number, width: number, length: number): Generator<[number, number]> {
  const x = at % width;
  for (let dy = -width; dy <= width; dy += width)
    for (let dx = -1; dx <= 1; dx += 1)
      if ((dx || dy) && x + dx >= 0 && x + dx < width && at + dy >= 0 && at + dy < length) yield [at + dy + dx, dx && dy ? 1.4 : 1];
}

/** How much marker there is in each pixel, and when the pen gets there: 0 first, 255 last, one stroke after the other. */
function trace({ data, width, height }: ImageData, scale: number): { line: Uint8Array; when: Uint8Array } {
  const size = width * height, white = new Float32Array(size), much = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    white[i] = Math.max(0, Math.min(1, (Math.min(data[4 * i], data[4 * i + 1], data[4 * i + 2]) - 150) / 70));
    much[i] = white[i] > 0.5 ? 1 : 0;
  }
  // Marker is nearly white and thin: where all is white round about, it is the wall.
  const reach = Math.max(1, Math.round(6 * scale)), near = mean(mean(much, width, height, reach), width, height, reach);
  const thin = new Uint8Array(size), on = new Uint8Array(size), line = new Uint8Array(size), when = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) thin[i] = near[i] < 0.62 && white[i] > 0.35 ? 1 : 0;
  for (const lot of lots(thin, width)) if (lot.length > 68 * scale * scale) for (const at of lot) {
    line[at] = 255 * smooth(0.2, 0.62, white[at]);
    on[at] = 1;
    for (const [next] of beside(at, width, size)) {
      on[next] = 1;
      line[next] ||= 255 * smooth(0.2, 0.62, white[next]);
    }
  }
  // Each stroke from its left end, a tall drawing's from its top.
  const tall = height > 1.6 * width, first = (at: number) => (tall ? at : (at % width) * height + Math.floor(at / width));
  const strokes = lots(on, width).map((lot) => ({ lot, begin: lot.reduce((a, b) => (first(b) < first(a) ? b : a)) })).sort((a, b) => first(a.begin) - first(b.begin));
  const way = new Float32Array(size).fill(Infinity);
  let before = 0;
  for (const { lot, begin } of strokes) {
    way[begin] = before;
    let edge = [begin], longest = before;
    while (edge.length) {
      const next: number[] = [];
      for (const at of edge) for (const [to, cost] of beside(at, width, size)) if (on[to] && way[at] + cost < way[to]) next.push(to), (way[to] = way[at] + cost);
      edge = next;
    }
    for (const at of lot) longest = Math.max(longest, way[at]);
    before = longest + 20 * scale;
  }
  for (let i = 0; i < size; i += 1) if (on[i]) when[i] = (255 * way[i]) / before;
  return { line, when };
}

/** Lifts the drawings off the cover; `cut` gives a piece of it at a size. */
export function chalkOf(cut: (box: readonly number[], width: number, height: number) => ReturnType<typeof canvas>): Chalk[] {
  const ratio = Math.min(2, Math.max(1, devicePixelRatio || 1));
  return DRAWINGS.map(([[x0, y0, x1, y1], size, left, top]) => {
    const width = Math.round((x1 - x0) * size), height = Math.round((y1 - y0) * size), wide = Math.round(width * ratio), high = Math.round(height * ratio);
    const cover = cut([x0, y0, x1 - x0, y1 - y0], wide, high).pen.getImageData(0, 0, wide, high), { line, when } = trace(cover, size * ratio), frame = new ImageData(wide, high);
    frame.data.fill(255);
    return {
      left, top, width, height, pixels: { width: wide, height: high },
      draw(pen, far) {
        const come = far * 268 - 6;
        for (let i = 0; i < line.length; i += 1) frame.data[4 * i + 3] = line[i] * Math.max(0, Math.min(1, (come - when[i]) / 6));
        pen.putImageData(frame, 0, 0);
      },
    };
  });
}
