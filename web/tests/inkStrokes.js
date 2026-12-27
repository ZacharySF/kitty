// Made-up handwriting for the ink tests and the measurements: cursive words, slower where the line bends (the two-thirds
// power law hands follow), pressed harder on the way down, with a digitizer's noise. The same seed gives the same strokes.
export function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** One word of `letters` loops from (x, y), `size` high: samples `[t ms, x, y, pressure, tiltX, tiltY]` at `rate` a second. */
export function word(x, y, { letters = 3, size = 22, rate = 133, seed = 1, noise = 0.12 } = {}) {
  const next = random(seed), loops = [];
  for (let left = 0, i = 0; i < letters; i++) { const wide = 0.75 + next() * 0.5; loops.push({ tall: 0.55 + next() * 0.9, wide, left }); left += wide; }
  const at = (u) => {
    const i = Math.min(letters - 1, Math.floor(u)), f = u - i, { tall, wide, left } = loops[i], a = f * Math.PI * 2;
    return [x + (left + f * wide) * size * 0.75 - Math.sin(a) * size * 0.32, y - (1 - Math.cos(a)) * size * 0.5 * tall];
  };
  const samples = [];
  let u = 0, t = 0;
  while (u < letters) {
    const [a, b, c] = [at(Math.max(0, u - 0.01)), at(u), at(Math.min(letters, u + 0.01))];
    const [vx, vy, wx, wy] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]];
    const step = Math.hypot(wx, wy) || 0.01, bend = Math.abs(Math.atan2(vx * wy - vy * wx, vx * wx + vy * wy)) / step;
    const speed = Math.min(0.55, 0.16 / Math.cbrt(bend + 0.02)) * (0.35 + 0.65 * Math.min(1, u * 5, (letters - u) * 5)); // px a ms
    const ends = Math.min(1, u * 8, (letters - u) * 8);
    samples.push([t, b[0] + (next() - 0.5) * noise, b[1] + (next() - 0.5) * noise, Math.max(0.02, (0.34 + (wy / step) * 0.14 + (next() - 0.5) * 0.02) * ends), 28 + next() * 2, -36 + next() * 2]);
    const dt = 1000 / rate;
    t += dt;
    u += (speed * dt) / step * 0.01;
  }
  return samples;
}
/** `count` words in lines across a page `width` wide. */
export function page(count, { width = 1700, size = 20, rate = 133 } = {}) {
  const next = random(7), words = [];
  let x = 40, y = 60;
  for (let i = 0; i < count; i++) {
    const letters = 1 + Math.floor(next() * 4);
    words.push(word(x, y, { letters, size, rate, seed: i + 1 }));
    x += letters * size * 0.8 + size;
    if (x > width) { x = 40; y += size * 1.9; }
  }
  return words;
}
/** A word as an element of a page saved before strokes were packed. */
export function pointsElement(samples, i, extra = {}) {
  const xs = samples.map((s) => s[1]), ys = samples.map((s) => s[2]), x = Math.min(...xs), y = Math.min(...ys);
  return { id: `stroke-${i}`, kind: "pen", layer: "default", x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, color: "#e7dfef", fill: "none", width: 3,
    points: samples.map((s) => [s[1] - x, s[2] - y, s[3]]), ...extra };
}
