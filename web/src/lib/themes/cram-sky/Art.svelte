<script lang="ts">
  import { SKY_SEED, comet, cometAt, dotGrid, driftLoop, paintBand, paintComet, paintStars, paintStreak, shootingInk, shootingStar, twinkleSprites, type Rgb, type SkyColours, type Twinkle } from "./sky.ts";
  import { onBeat } from "./beat.ts";
  import { TURN, type SaturnFrame, type SaturnJob } from "./saturn.ts";
  import type { SaturnMessage } from "./saturn.worker.ts";
  import { skyPlaces, type BlackHoleFrame, type BlackHoleJob } from "./blackhole.ts";
  import type { BlackHoleMessage } from "./blackhole.worker.ts";
  import { watchScreenSize } from "./screen.ts";
  import { changing } from "../change.svelte";
  import { stage } from "../stage.svelte";

  /**
   * CRAM's own sky, its code taken over as it runs there (sky.ts, saturn.ts, blackhole.ts): a night sky with the Milky
   * Way across it, in the app's dither, with Saturn and a small far-off black hole in it. It drifts: the band and the
   * faint stars hold still while brighter, nearer stars slide slowly left, the nearest fastest, a few of them slowly
   * fade out and back in (twinkle), Saturn turns, the black hole's disk swirls, a shooting star crosses every 8-25 s and
   * a comet every minute or two.
   * Each depth is painted once per window size, one canvas pixel per dot, every dot the same whole number
   * of device pixels (`dotGrid`) so a fractional screen scale can't stretch them into stripes. The moving depths slide
   * by transform one whole dot at a time, a twinkling star is its own tiny sprite, a few to a beat that fades by
   * opacity, so nothing on the page is redrawn while the sky moves;
   * Saturn's turn and the black hole's swirl are each painted a few times a second by a worker straight onto its own
   * canvas, off the main thread. While nobody sees it all of that waits; with less motion the sky holds still.
   */
  /** CRAM's Dusk: its ground and ink, its accent, and the sweep Saturn and the black hole are painted in. */
  const DUSK = {
    ground: "oklch(0.07 0.0126 255)", ink: "oklch(0.95 0.0084 255)", accent: "oklch(0.72 0.15 32)",
    sweep: ["oklch(0.72 0.15 32)", "oklch(0.83 0.11 68)", "oklch(0.78 0.09 228)"],
  } as const;
  let box = $state<HTMLDivElement>();
  let far = $state<HTMLCanvasElement>();
  /** the moving depths, each a strip of stars and its twinkling stars' sprites */
  let mid = $state<HTMLDivElement>();
  let near = $state<HTMLDivElement>();
  let midStars = $state<HTMLCanvasElement>();
  let nearStars = $state<HTMLCanvasElement>();
  let streak = $state<HTMLCanvasElement>();
  /** a comet: its sprite, in a box that carries it across and one that carries it up or down, a whole dot at a time */
  let cometAcross = $state<HTMLDivElement>();
  let cometDown = $state<HTMLDivElement>();
  let cometSprite = $state<HTMLCanvasElement>();
  /** Saturn and the black hole: each a canvas its worker paints */
  let saturnCanvas = $state<HTMLCanvasElement>();
  let holeCanvas = $state<HTMLCanvasElement>();
  /** the window in device px and the screen scale, as the browser lays it out */
  let size = $state({ W: 0, H: 0, ratio: 1 });
  $effect(() => {
    const el = box;
    if (!el) return;
    // a zoom changes the scale but not the device size; it must repaint too, or the sky keeps its old size
    return watchScreenSize(el, (s) => (size = s));
  });

  /** a twinkling star's sprite as shown: its dots and where it sits on its strip in CSS px */
  type Sprite = { d: Uint8ClampedArray<ArrayBuffer>; w: number; h: number; left: number; top: number };
  /** one beat of a depth's twinkle and the stars on it */
  type Beat = { twinkle: Twinkle; sprites: Sprite[] };
  /** the colours as painted, the grid and loops they were painted for, and each moving depth's twinkle beats */
  let once = false;
  let painted = $state.raw<{ c: SkyColours; w: number; h: number; k: number; ratio: number; period: number; beats: [Beat[], Beat[]] } | null>(null);

  /** Saturn's painter (saturn.worker.ts), which owns its canvas, and the frame it last laid out with where it goes */
  let saturnWorker = $state<Worker | null>(null);
  let saturn = $state.raw<{ frame: SaturnFrame; place: SaturnJob["place"] } | null>(null);
  $effect(() => {
    const el = saturnCanvas;
    if (!el) return;
    const w = new Worker(new URL("./saturn.worker.ts", import.meta.url), { type: "module" });
    const canvas = el.transferControlToOffscreen();
    w.postMessage({ canvas } satisfies SaturnMessage, [canvas]);
    w.onmessage = (e: MessageEvent<{ job: SaturnJob; frame: SaturnFrame }>) => (saturn = { frame: e.data.frame, place: e.data.job.place });
    saturnWorker = w;
    return () => {
      w.terminate();
      saturnWorker = null;
    };
  });

  /** The black hole's painter (blackhole.worker.ts), and the frame it last laid out with where it goes; none in a
   * window too small for it */
  let holeWorker = $state<Worker | null>(null);
  let hole = $state.raw<{ frame: BlackHoleFrame; place: BlackHoleJob["place"] } | null>(null);
  $effect(() => {
    const el = holeCanvas;
    if (!el) return;
    const w = new Worker(new URL("./blackhole.worker.ts", import.meta.url), { type: "module" });
    const canvas = el.transferControlToOffscreen();
    w.postMessage({ canvas } satisfies BlackHoleMessage, [canvas]);
    w.onmessage = (e: MessageEvent<{ job: BlackHoleJob; frame: BlackHoleFrame }>) => (hole = { frame: e.data.frame, place: e.data.job.place });
    holeWorker = w;
    return () => {
      w.terminate();
      holeWorker = null;
    };
  });

  /** Nobody sees it, or the look before it is on its way out: it stands where it is. */
  const waits = $derived(stage.unseen || changing());
  $effect(() => {
    const rests = { hidden: waits };
    saturnWorker?.postMessage(rests satisfies SaturnMessage);
    holeWorker?.postMessage(rests satisfies BlackHoleMessage);
  });

  $effect(() => {
    const { W, H, ratio } = size;
    const canvases = [far, midStars, nearStars] as const;
    const held = stage.reduced;
    const worker = saturnWorker;
    const holePainter = holeWorker;
    if (!W || !H || !worker || !holePainter || canvases.some((c) => !c)) return;
    // at once the first time, then once a resize settles (painting the band takes a few tens of ms)
    const id = setTimeout(
      () => {
        painted = paint(canvases as [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement], W, H, ratio, held);
        const { k } = dotGrid(W, H, ratio);
        const { saturn: place, hole: spot } = skyPlaces(W / ratio, H / ratio);
        const c = { ground: painted.c.ground, ink: painted.c.ink, sweep: [rgb(DUSK.sweep[0]), rgb(DUSK.sweep[1]), rgb(DUSK.sweep[2])] } as const;
        worker.postMessage({ R: (place.r * ratio) / k, c, still: held, place: { x: place.x, y: place.y, k, ratio } } satisfies SaturnJob);
        if (spot) holePainter.postMessage({ Rs: (spot.r * ratio) / k, c, still: held, place: { x: spot.x, y: spot.y, k, ratio } } satisfies BlackHoleJob);
        else {
          holePainter.postMessage({ off: true } satisfies BlackHoleMessage);
          hole = null;
        }
        once = true;
      },
      once ? 120 : 0
    );
    return () => clearTimeout(id);
  });

  // Saturn in its place, whole dots from the window's corner
  $effect(() => {
    const s = saturn;
    const el = saturnCanvas;
    if (!s || !el) return;
    const { frame, place } = s;
    const dot = place.k / place.ratio;
    el.style.left = `${Math.round(place.x / dot - frame.cx) * dot}px`;
    el.style.top = `${Math.round(place.y / dot - frame.cy) * dot}px`;
    el.style.inlineSize = `${frame.w * dot}px`;
    el.style.blockSize = `${frame.h * dot}px`;
  });

  // the black hole in its place the same way, or hidden where the window is too small for it
  $effect(() => {
    const h = hole;
    const el = holeCanvas;
    if (!el) return;
    el.hidden = !h;
    if (!h) return;
    const { frame, place } = h;
    const dot = place.k / place.ratio;
    el.style.left = `${Math.round(place.x / dot - frame.cx) * dot}px`;
    el.style.top = `${Math.round(place.y / dot - frame.cy) * dot}px`;
    el.style.inlineSize = `${frame.w * dot}px`;
    el.style.blockSize = `${frame.h * dot}px`;
  });

  let probe: CanvasRenderingContext2D | null = null;
  /** a CSS colour (oklch included) as RGB */
  function rgb(css: string): Rgb {
    probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const g = probe!;
    g.clearRect(0, 0, 1, 1);
    g.fillStyle = css;
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  }

  /** Puts `d` (`w` × `h` dots) on `c`, one canvas pixel per dot, shown `k` device px a dot. */
  function put(c: HTMLCanvasElement, d: Uint8ClampedArray<ArrayBuffer>, w: number, h: number, k: number, ratio: number) {
    c.width = w;
    c.height = h;
    c.style.inlineSize = `${(w * k) / ratio}px`;
    c.style.blockSize = `${(h * k) / ratio}px`;
    c.getContext("2d")!.putImageData(new ImageData(d, w, h), 0, 0);
  }

  function paint([farC, midC, nearC]: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement], W: number, H: number, ratio: number, held: boolean) {
    const { k, w, h } = dotGrid(W, H, ratio);
    const c: SkyColours = { ground: rgb(DUSK.ground), ink: rgb(DUSK.ink), accent: rgb(DUSK.accent), chat: rgb(DUSK.accent) };
    put(farC, paintBand(w, h, c), w, h, k, ratio);
    const { period } = driftLoop(w, k, ratio, 1);
    put(midC, paintStars(period, w, h, 1, c, SKY_SEED, held), period + w, h, k, ratio);
    put(nearC, paintStars(period, w, h, 2, c, SKY_SEED, held), period + w, h, k, ratio);
    const dot = k / ratio;
    const beats = (depth: 1 | 2) => {
      const by = new Map<number, Beat>();
      for (const s of twinkleSprites(period, w, h, depth, c, held)) {
        let beat = by.get(s.twinkle.beat);
        if (!beat) by.set(s.twinkle.beat, (beat = { twinkle: s.twinkle, sprites: [] }));
        beat.sprites.push({ d: s.d, w: s.w, h: s.h, left: s.x * dot, top: s.y * dot });
      }
      return [...by.values()];
    };
    return { c, w, h, k, ratio, period, beats: [beats(1), beats(2)] as [Beat[], Beat[]] };
  }

  /** Puts a twinkling star's sprite in its place on its strip. */
  function show(s: Sprite, k: number, ratio: number) {
    return (el: HTMLCanvasElement) => {
      put(el, s.d, s.w, s.h, k, ratio);
      el.style.left = `${s.left}px`;
      el.style.top = `${s.top}px`;
    };
  }

  /** Fades a beat's stars slowly out and back in, over and over; the compositor runs it. */
  function fade(t: Twinkle) {
    return (el: HTMLDivElement) => {
      const run = el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35, easing: "ease-in-out" }, { opacity: t.low, offset: 0.65, easing: "ease-in-out" }, { opacity: 1 }], {
        duration: t.period,
        delay: t.delay,
        iterations: Infinity
      });
      return () => run.cancel();
    };
  }

  // the drift: each moving depth slides one dot per step, a period in all, then starts over looking the same
  $effect(() => {
    const p = painted;
    if (!p || stage.reduced) return;
    const runs = ([mid, near] as const).map((el, i) => {
      const depth = (i + 1) as 1 | 2;
      const loop = driftLoop(p.w, p.k, p.ratio, depth);
      return el!.animate([{ transform: "translateX(0)" }, { transform: `translateX(${-loop.shift}px)` }], {
        duration: loop.seconds * 1000,
        iterations: Infinity,
        easing: `steps(${loop.steps}, end)`
      });
    });
    return () => runs.forEach((a) => a.cancel());
  });

  // Drift and twinkle are slow: Saturn's beat moves them on instead of every frame, which costs the computer half as
  // much. While nobody sees it everything waits where it is. A tick later, when the stars just painted twinkle.
  $effect(() => {
    const rests = waits;
    if (!painted || stage.reduced) return;
    let stop: (() => void) | undefined;
    queueMicrotask(() => {
      const all = box?.getAnimations({ subtree: true }) ?? [], slow = all.filter((run) => !run.id);
      // A shooting star and a comet pass at the screen's own rate.
      for (const run of all) if (run.id && !rests) run.play(); else run.pause();
      if (rests) return;
      let before = performance.now();
      stop = onBeat(TURN.fps, () => {
        const now = performance.now(), passed = now - before;
        before = now;
        for (const run of slow) run.currentTime = ((run.currentTime as number | null) ?? 0) + passed;
      });
    });
    return () => stop?.();
  });

  // a shooting star every 8-25 s, in the theme's accent and chat colour by turns; none while the tab is
  // hidden; a new sky each time the app opens
  $effect(() => {
    const p = painted;
    const el = streak;
    if (!p || !el || stage.reduced) return;
    const seed = (Math.random() * 2 ** 32) >>> 0;
    let n = 0;
    let timer = 0;
    let flight: Animation | null = null;
    const next = () => (timer = window.setTimeout(fly, shootingStar(seed, n).wait));
    const fly = () => {
      const i = n++;
      const s = shootingStar(seed, i);
      if (!stage.unseen) {
        const span = Math.hypot(s.dx, s.dy);
        const length = Math.round(0.07 * p.w);
        const sprite = paintStreak(s.dx / span, s.dy / span, length, shootingInk(i, p.c));
        put(el, sprite.d, sprite.w, sprite.h, p.k, p.ratio);
        const dot = p.k / p.ratio;
        // the head starts at (x, y) and travels (dx, dy); the sprite rides along with it
        const wide = (p.w * p.k) / p.ratio;
        el.style.left = `${s.x * wide - sprite.head[0] * dot}px`;
        el.style.top = `${(s.y * p.h * p.k) / p.ratio - sprite.head[1] * dot}px`;
        flight = el.animate(
          [
            { transform: "translate(0, 0)", opacity: 0 },
            { opacity: 1, offset: 0.15 },
            { opacity: 1, offset: 0.7 },
            { transform: `translate(${s.dx * wide}px, ${s.dy * wide}px)`, opacity: 0 }
          ],
          { duration: s.ms, easing: "linear", id: "shooting-star" }
        );
      }
      next();
    };
    next();
    return () => {
      clearTimeout(timer);
      flight?.cancel();
    };
  });

  // a comet every minute or two, slowly across part of the sky on a gentle arc: carried across and down by two
  // boxes that each step a whole dot at a time along the arc's points, so its dots stay crisp; none while the tab
  // is hidden
  $effect(() => {
    const p = painted;
    const across = cometAcross;
    const down = cometDown;
    const el = cometSprite;
    if (!p || !across || !down || !el || stage.reduced) return;
    const seed = (Math.random() * 2 ** 32) >>> 0;
    let n = 0;
    let timer = 0;
    let flight: Animation[] = [];
    const next = () => (timer = window.setTimeout(fly, comet(seed, n).wait));
    const fly = () => {
      const i = n++;
      const c = comet(seed, i);
      if (!stage.unseen) {
        const span = Math.hypot(c.dx, c.dy);
        const sprite = paintComet(c.dx / span, c.dy / span, Math.round(0.16 * p.w), p.c, i);
        put(el, sprite.d, sprite.w, sprite.h, p.k, p.ratio);
        const dot = p.k / p.ratio;
        across.style.left = `${(Math.round(c.x * p.w) - sprite.head[0]) * dot}px`;
        across.style.top = `${(Math.round(c.y * p.h) - sprite.head[1]) * dot}px`;
        // the arc as whole dots from the start, a point every 1/24 of the flight
        const points = Array.from({ length: 25 }, (_, s) => cometAt(c, s / 24).map((v) => Math.round(v * p.w)));
        const keys = (axis: 0 | 1): Keyframe[] =>
          points.map((pt, s) => ({
            transform: `translate${axis ? "Y" : "X"}(${pt[axis] * dot}px)`,
            offset: s / 24,
            easing: `steps(${Math.max(1, Math.abs((points[s + 1] ?? pt)[axis] - pt[axis]))}, end)`
          }));
        flight = [
          across.animate(keys(0), { duration: c.ms, id: "comet" }),
          down.animate(keys(1), { duration: c.ms, id: "comet" }),
          el.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: c.ms, id: "comet" })
        ];
      }
      next();
    };
    next();
    return () => {
      clearTimeout(timer);
      flight.forEach((a) => a.cancel());
    };
  });
</script>

<div class="sky" bind:this={box} aria-hidden="true">
  <canvas bind:this={far}></canvas>
  <!-- the black hole is far off: the nearer stars drift in front of it -->
  <canvas class="hole" bind:this={holeCanvas} hidden></canvas>
  <div class="moves" bind:this={mid}>
    <canvas bind:this={midStars}></canvas>
    {@render twinkles(0)}
  </div>
  <div class="moves" bind:this={near}>
    <canvas bind:this={nearStars}></canvas>
    {@render twinkles(1)}
  </div>
  <div class="comet" bind:this={cometAcross}>
    <div bind:this={cometDown}>
      <canvas bind:this={cometSprite}></canvas>
    </div>
  </div>
  <canvas class="saturn" bind:this={saturnCanvas}></canvas>
  <canvas class="streak" bind:this={streak}></canvas>
</div>

{#snippet twinkles(depth: 0 | 1)}
  {#if painted}
    {#each painted.beats[depth] as beat, i (i)}
      <div class="beat" {@attach fade(beat.twinkle)}>
        {#each beat.sprites as s, j (j)}
          <canvas {@attach show(s, painted.k, painted.ratio)}></canvas>
        {/each}
      </div>
    {/each}
  {/if}
{/snippet}

<style>
  .sky {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  canvas {
    position: absolute;
    inset: 0 auto auto 0;
    image-rendering: pixelated;
  }
  .moves,
  .beat {
    position: absolute;
    inset: 0 auto auto 0;
  }
  .moves {
    will-change: transform;
  }
  .streak,
  .comet canvas {
    opacity: 0;
    will-change: transform, opacity;
  }
  .comet,
  .comet div {
    position: absolute;
    inset: 0 auto auto 0;
  }
  .comet,
  .comet div {
    will-change: transform;
  }
</style>
