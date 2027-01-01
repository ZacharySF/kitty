/** The dots that show his voice: they leave their places on the page, stand in a line and swing; let go, they return and are gone. */
const N = 80, STEP = 9;
/** So long they take to come together and to go, in s. */
const COMES = 0.9, GOES = 0.8;
type Dot = { x: number; y: number; colour: string; late: number };
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Draws on `canvas` while `held()`, then until the dots are gone, and calls `done`. `y` is where their line stands in a page
 * `w` by `h` px, `level` how loud it is now. With `still` they do not travel: only the voice moves them. Answers with what ends it.
 */
export function drawVoice(canvas: HTMLCanvasElement, { w, h, y, colours, level, held, still, done }: {
  w: number; h: number; y: number; colours: readonly string[]; level: () => number; held: () => boolean; still: boolean; done: () => void;
}): () => void {
  const pen = canvas.getContext("2d")!, ratio = devicePixelRatio || 1, step = Math.min(STEP, (w - 40) / N), left = w / 2 - ((N - 1) * step) / 2;
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  const on = (value: number) => Math.round(value / 8) * 8;
  const dots: Dot[] = Array.from({ length: N }, () => ({ x: on(w * (0.04 + 0.92 * Math.random())), y: on(Math.random() ** 1.4 * h * 0.77) + 1, colour: "", late: Math.random() * 0.35 })).sort((a, b) => a.x - b.x);
  dots.forEach((dot, i) => { dot.colour = colours[Math.floor((i / N) * colours.length)]; });
  /** The newest sound is in the middle and runs out to both sides. */
  const trail = new Float32Array(N / 2);
  let amount = 0, loud = 0, shift = 0, last = performance.now(), frame = requestAnimationFrame(draw);
  function draw(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000), on = held();
    last = now;
    amount = Math.max(0, Math.min(1, amount + (on ? dt / COMES : -dt / GOES)));
    pen.clearRect(0, 0, w, h);
    if (!on && !amount) return done();
    loud += ((on ? level() : 0) - loud) * (1 - Math.exp(-dt * 22));
    for (shift += dt * 27; shift >= 1; shift -= 1) { trail.copyWithin(0, 1); trail[trail.length - 1] = loud; }
    pen.globalAlpha = Math.min(1, amount * 4);
    dots.forEach(({ x, y: from, colour, late }, i) => {
      const far = i < N / 2 ? i : N - 1 - i, there = still ? 1 : ease(Math.max(0, Math.min(1, amount * 1.35 - late)));
      const swing = trail[far] * Math.sin(i * 0.62 + now / 90) * 120 * (0.35 + 0.65 * (far / (N / 2)));
      pen.fillStyle = colour;
      pen.beginPath();
      pen.arc(x + (left + i * step - x) * there, from + (y - from + swing) * there, 1.2 + 1.9 * there, 0, 7);
      pen.fill();
    });
    frame = requestAnimationFrame(draw);
  }
  return () => cancelAnimationFrame(frame);
}
