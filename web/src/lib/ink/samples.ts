/**
 * What a pen gave for one stroke, whole: where, how hard, how slanted and when. In memory one row of `STRIDE` numbers a
 * sample; saved as one short text, since a page of handwriting written out as numbers is megabytes.
 */
export const STRIDE = 6;
/** x, y, pressure 0…1, tilt in degrees along x and y, ms since the stroke began. */
export type Samples = Float32Array;
export const X = 0, Y = 1, PRESSURE = 2, TILT_X = 3, TILT_Y = 4, TIME = 5;
export const countOf = (samples: Samples) => samples.length / STRIDE;

/** A stroke still being written: it grows without copying what is there. */
export class Recording {
  count = 0;
  #data = new Float32Array(256 * STRIDE);
  push(x: number, y: number, pressure: number, tiltX: number, tiltY: number, time: number) {
    const at = this.count * STRIDE;
    if (at === this.#data.length) { const more = new Float32Array(at * 2); more.set(this.#data); this.#data = more; }
    this.#data.set([x, y, pressure, tiltX, tiltY, time], at);
    this.count++;
  }
  /** All of a stroke at once, in place of what is there. */
  take(samples: Samples) {
    this.#data = samples.slice();
    this.count = countOf(samples);
  }
  /** What is there so far; it stays the recording's own memory. */
  get samples(): Samples { return this.#data.subarray(0, this.count * STRIDE); }
}

export function boundsOf(samples: Samples) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i < samples.length; i += STRIDE) {
    left = Math.min(left, samples[i]); right = Math.max(right, samples[i]);
    top = Math.min(top, samples[i + 1]); bottom = Math.max(bottom, samples[i + 1]);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}
/** The samples moved by (dx, dy), then stretched. */
export function moved(samples: Samples, dx: number, dy: number, sx = 1, sy = 1): Samples {
  const out = samples.slice();
  for (let i = 0; i < out.length; i += STRIDE) { out[i] = (out[i] + dx) * sx; out[i + 1] = (out[i + 1] + dy) * sy; }
  return out;
}

// Saved: version, `scale` (steps a unit of the page), how many samples, then one row a channel. Positions and times are kept
// as the change of the change, which a hand keeps near 0; every number takes a byte for each 7 bits, and a run of zeros two.
const VERSION = 1;
const PRESSURES = 1023;
/** Per channel: steps a unit, how often the difference is taken, and whether runs of 0 are counted instead of written. */
const channels = (scale: number): [at: number, steps: number, order: 1 | 2, runs: boolean][] =>
  [[X, scale, 2, false], [Y, scale, 2, false], [PRESSURE, PRESSURES, 1, true], [TILT_X, 1, 1, true], [TILT_Y, 1, 1, true], [TIME, 1, 2, true]];

/** Fine enough for the size it was written at: a hundredth of a pixel then, however far in or out. */
export const scaleFor = (zoom: number) => Math.max(4, Math.min(5000, Math.round(100 * zoom)));

export function pack(samples: Samples, scale: number): string {
  const count = countOf(samples), bytes: number[] = [VERSION];
  const write = (value: number) => { while (value > 127) { bytes.push((value & 127) | 128); value = Math.floor(value / 128); } bytes.push(value); };
  write(scale);
  write(count);
  for (const [at, steps, order, runs] of channels(scale)) {
    let last = 0, change = 0, zeros = 0;
    const flush = () => { if (zeros) { bytes.push(0); write(zeros - 1); zeros = 0; } };
    for (let i = 0; i < count; i++) {
      const value = Math.round(samples[i * STRIDE + at] * steps), step = value - last, d = order === 2 ? step - change : step;
      last = value;
      change = step;
      if (runs && !d) { zeros++; continue; }
      flush();
      write(d < 0 ? -d * 2 - 1 : d * 2);
    }
    flush();
  }
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.slice(i, i + 8192));
  return btoa(text);
}

/** The samples of a saved stroke and the steps it was saved in; none of a text that is not one. */
export function unpack(text: string): { samples: Samples; scale: number } {
  const raw = atob(text);
  let place = 1;
  const read = () => { let value = 0, unit = 1, byte; do { byte = raw.charCodeAt(place++); value += (byte & 127) * unit; unit *= 128; } while (byte > 127); return value; };
  if (raw.charCodeAt(0) !== VERSION) return { samples: new Float32Array(0), scale: 100 };
  const scale = read(), count = read(), samples = new Float32Array(count * STRIDE);
  for (const [at, steps, order, runs] of channels(scale)) {
    let last = 0, change = 0, zeros = 0;
    for (let i = 0; i < count; i++) {
      let d = 0;
      if (zeros) zeros--;
      else {
        const value = read();
        if (value || !runs) d = value % 2 ? -(value + 1) / 2 : value / 2;
        else zeros = read();
      }
      change = order === 2 ? change + d : d;
      last += change;
      samples[i * STRIDE + at] = last / steps;
    }
  }
  return { samples, scale };
}
