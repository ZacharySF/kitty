<script module lang="ts">
  import sheet from "./cat.webp?url";
  import { COLUMNS, FRAMES, H, W } from "./catSheet";

  /** A cell of a frame: not hers, hers but dark, lit. */
  const CLEAR = 0, LIT = 2;
  let read: Promise<Uint8Array> | undefined;
  /** Every cell of every frame, read from the sheet once. */
  const cells = () => (read ??= (async () => {
    const image = new Image();
    image.src = sheet;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.naturalWidth, height: image.naturalHeight }), pen = canvas.getContext("2d", { willReadFrequently: true })!;
    pen.drawImage(image, 0, 0);
    const all = new Uint8Array(FRAMES * W * H);
    for (let i = 0; i < FRAMES; i++) {
      const { data } = pen.getImageData((i % COLUMNS) * W, Math.floor(i / COLUMNS) * H, W, H);
      for (let cell = 0; cell < W * H; cell++) all[i * W * H + cell] = data[cell * 4 + 3] < 128 ? CLEAR : data[cell * 4] < 128 ? 1 : LIT;
    }
    return all;
  })());
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { still } from "../motion";
  import { THEME_EVENT } from "../themes";
  import { blinkAt, EYES, frameAt, RATE, RISE, SINK } from "./catSheet";

  /**
   * Rika on home, in dots of two device pixels as every dotted thing here (dither.ts): asleep her head lies on her paws, awake
   * she looks. What she is made of is in here alone. She is drawn only when a dot changes, and not at all while nobody can see her.
   */
  let { awake, seen }: { awake: boolean; /** Her page is the one that is open. */ seen: boolean } = $props();
  let canvas: HTMLCanvasElement;
  let all: Uint8Array | undefined;
  /** How far her head is up. */
  let up = 0;
  let ink = 0, ground = 0, beat = 0, drawn = "", last = 0, timer: ReturnType<typeof setTimeout> | undefined, frame = 0;

  /** The theme's two colours for her, as a canvas keeps a cell. */
  function dye() {
    const pen = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!, { color, outlineColor } = getComputedStyle(canvas);
    [ink, ground] = [color, outlineColor].map((value) => {
      pen.fillStyle = value;
      pen.fillRect(0, 0, 1, 1);
      return new Uint32Array(pen.getImageData(0, 0, 1, 1).data.buffer)[0];
    });
    drawn = "";
  }
  function draw() {
    if (!all) return;
    const at = frameAt(up, beat), blink = blinkAt(up, beat), name = `${at} ${blink}`;
    if (name === drawn) return;
    drawn = name;
    const pen = canvas.getContext("2d")!, picture = pen.createImageData(W, H), out = new Uint32Array(picture.data.buffer);
    for (let y = 0, cell = 0; y < H; y++) for (let x = 0; x < W; x++, cell++) {
      const eyes = blink !== null && x >= EYES.left && x <= EYES.right && y >= EYES.top && y <= EYES.bottom;
      const value = all[(eyes ? blink : at) * W * H + cell];
      if (value !== CLEAR) out[cell] = value === LIT ? ink : ground;
    }
    pen.putImageData(picture, 0, 0);
  }
  /** Goes on from where she is: her head on its way, or the next breath. */
  function go() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (!all) return;
    const goal = awake ? 1 : 0;
    if (still()) {
      up = goal;
      beat = 0;
      return draw();
    }
    draw();
    if (!seen || document.hidden) return;
    if (up === goal) {
      timer = setTimeout(() => { beat += 1; go(); }, 1000 / RATE);
      return;
    }
    last = performance.now();
    frame = requestAnimationFrame(function move(now) {
      const by = Math.max(0, Math.min(50, now - last)) / (awake ? RISE : SINK);
      last = now;
      up = awake ? Math.min(1, up + by) : Math.max(0, up - by);
      if (up === goal) { beat = 0; go(); }
      else { draw(); frame = requestAnimationFrame(move); }
    });
  }
  $effect(() => { void awake; void seen; go(); });
  onMount(() => {
    const look = () => { dye(); go(); };
    let here = true;
    dye();
    // Another page may have come while her pictures were read.
    void cells().then((read) => { if (here) { all = read; go(); } });
    document.addEventListener("visibilitychange", go);
    window.addEventListener(THEME_EVENT, look);
    return () => {
      here = false;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", go);
      window.removeEventListener(THEME_EVENT, look);
    };
  });
</script>

<canvas bind:this={canvas} width={W} height={H} aria-hidden="true"></canvas>

<style>
  /* What is not lit of her is the ground: nothing shines through her. */
  canvas {
    display: block;
    width: calc(170 * var(--dot));
    height: calc(114 * var(--dot));
    color: var(--ink);
    outline: 0 solid var(--solid-void);
    image-rendering: pixelated;
  }
</style>
