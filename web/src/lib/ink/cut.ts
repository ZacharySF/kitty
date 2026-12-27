/** The eraser that takes only what it touches, and the scribble that strikes out what lies under it. */
import { STRIDE, boundsOf, countOf, type Samples } from "./samples.ts";

/** What is left of a stroke once a round eraser at (x, y) has passed: its pieces, or null where it was not touched. */
export function cut(samples: Samples, x: number, y: number, radius: number): Samples[] | null {
  const count = countOf(samples), pieces: Samples[] = [];
  const inside = (i: number) => Math.hypot(samples[i * STRIDE] - x, samples[i * STRIDE + 1] - y) < radius;
  let run: number[] = inside(0) ? [] : [...samples.subarray(0, STRIDE)], touched = inside(0);
  const end = () => { if (run.length > STRIDE) pieces.push(Float32Array.from(run)); run = []; };
  const between = (i: number, t: number) => { for (let k = 0; k < STRIDE; k++) run.push(samples[i * STRIDE + k] * (1 - t) + samples[(i + 1) * STRIDE + k] * t); };
  for (let i = 0; i + 1 < count; i++) {
    const at = i * STRIDE, dx = samples[at + STRIDE] - samples[at], dy = samples[at + STRIDE + 1] - samples[at + 1], fx = samples[at] - x, fy = samples[at + 1] - y;
    // Where the way from this sample to the next goes in and out of the circle.
    const a = dx * dx + dy * dy, b = fx * dx + fy * dy, c = fx * fx + fy * fy - radius * radius, root = b * b - a * c;
    const goesIn = a && root > 0 ? (-b - Math.sqrt(root)) / a : c < 0 ? -1 : 2, comesOut = a && root > 0 ? (-b + Math.sqrt(root)) / a : c < 0 ? 2 : -1;
    if (goesIn >= 1 || comesOut <= 0) { run.push(...samples.subarray(at + STRIDE, at + 2 * STRIDE)); continue; }
    touched = true;
    if (goesIn > 0) { between(i, goesIn); end(); }
    run = [];
    if (comesOut < 1) { between(i, comesOut); run.push(...samples.subarray(at + STRIDE, at + 2 * STRIDE)); }
  }
  if (!touched) return null;
  end();
  return pieces;
}

/** Whether a stroke is a scribble: it goes back and forth at least five times, each time close to the last, as no word does. */
export function scribble(samples: Samples, fine: number): boolean {
  const count = countOf(samples);
  if (count < 12) return false;
  // Along the direction most of it goes, whichever way it is scribbled.
  let xx = 0, yy = 0, xy = 0, way = 0;
  for (let i = STRIDE; i < samples.length; i += STRIDE) { const dx = samples[i] - samples[i - STRIDE], dy = samples[i + 1] - samples[i - STRIDE + 1]; xx += dx * dx; yy += dy * dy; xy += dx * dy; way += Math.hypot(dx, dy); }
  const turn = 0.5 * Math.atan2(2 * xy, xx - yy), [c, s] = [Math.cos(turn), Math.sin(turn)];
  const across = Array.from({ length: count }, (_, i) => samples[i * STRIDE + 1] * c - samples[i * STRIDE] * s), broad = Math.max(...across) - Math.min(...across);
  const along = Array.from({ length: count }, (_, i) => samples[i * STRIDE] * c + samples[i * STRIDE + 1] * s), least = Math.min(...along), span = Math.max(...along) - least;
  if (span < 12 * fine || way < 5 * span) return false;
  let turns = 0, extreme = along[0], up: boolean | null = null;
  for (const at of along) {
    if (up === null) { if (Math.abs(at - extreme) > 0.35 * span) { up = at > extreme; extreme = at; } continue; }
    if (up ? at > extreme : at < extreme) extreme = at;
    else if (Math.abs(at - extreme) > 0.35 * span) { up = !up; extreme = at; turns++; }
  }
  return turns >= 5 && broad / turns < 0.2 * span;
}
/**
 * Whether a scribble strikes a line out: it crosses it at least three times. A shape that goes all round the scribble is
 * being filled in, and stays.
 */
export function strikes(over: Samples, line: readonly (readonly number[])[], dx: number, dy: number): boolean {
  if (goesRound(over, line, dx, dy)) return false;
  let crossed = 0;
  const side = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  for (let i = STRIDE; i < over.length; i += STRIDE) {
    const [ax, ay, bx, by] = [over[i - STRIDE], over[i - STRIDE + 1], over[i], over[i + 1]];
    for (let j = 1; j < line.length; j++) {
      const [px, py, qx, qy] = [line[j - 1][0] + dx, line[j - 1][1] + dy, line[j][0] + dx, line[j][1] + dy];
      if (Math.max(ax, bx) < Math.min(px, qx) || Math.min(ax, bx) > Math.max(px, qx) || Math.max(ay, by) < Math.min(py, qy) || Math.min(ay, by) > Math.max(py, qy)) continue;
      if (side(ax, ay, bx, by, px, py) * side(ax, ay, bx, by, qx, qy) < 0 && side(px, py, qx, qy, ax, ay) * side(px, py, qx, qy, bx, by) < 0 && ++crossed >= 3) return true;
    }
  }
  return false;
}
function goesRound(over: Samples, line: readonly (readonly number[])[], dx: number, dy: number): boolean {
  const { x, y, w, h } = boundsOf(over), cx = x + w / 2 - dx, cy = y + h / 2 - dy;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, inside = false;
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const a = line[i], b = line[j];
    left = Math.min(left, a[0]); right = Math.max(right, a[0]); top = Math.min(top, a[1]); bottom = Math.max(bottom, a[1]);
    if (a[1] > cy !== b[1] > cy && cx < ((b[0] - a[0]) * (cy - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  const [first, last] = [line[0], line[line.length - 1]], size = Math.hypot(right - left, bottom - top);
  return inside && size > 0.8 * Math.hypot(w, h) && Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.25 * size;
}
