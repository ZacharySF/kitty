<script module lang="ts">
  import { BREATHS, COLUMNS, EYES } from "./catSheet";
  import sheet from "./focus.webp?url";
  import { H, inOrder, SHARES, TIMES, W } from "./focusFace";

  /** Her two colours, as a canvas keeps a cell: #f5f5f7, and black for what of her is not lit, now or ever. */
  const LIT = 0xfff7f5f5, DARK = 0xff000000;
  /** Where a tile of the sheet begins. */
  const place = (tile: number) => [(tile % COLUMNS) * W, Math.floor(tile / COLUMNS) * H] as const;
  /** The sheet, her cells in the order they come, and her shape without a light. */
  type Her = { image: HTMLImageElement; order: Uint32Array; shape: Uint32Array };
  let read: Promise<Her> | undefined;
  const her = () => (read ??= (async () => {
    const image = new Image();
    image.src = sheet;
    await image.decode();
    const pen = Object.assign(document.createElement("canvas"), { width: W, height: H }).getContext("2d", { willReadFrequently: true })!;
    pen.drawImage(image, ...place(SHARES), W, H, 0, 0, W, H);
    const { data } = pen.getImageData(0, 0, W, H), light = new Uint8Array(W * H), shape = new Uint32Array(W * H);
    for (let cell = 0; cell < W * H; cell++) if (data[cell * 4 + 3]) { light[cell] = data[cell * 4]; shape[cell] = DARK; }
    return { image, order: inOrder(light), shape };
  })());
</script>

<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { devicePixelRatio } from "svelte/reactivity/window";
  import { fade } from "svelte/transition";
  import { still } from "../motion";
  import { studyTimer } from "../studyTimer.svelte";
  import { stage } from "../themes/stage.svelte";
  import { timerAlerts } from "../timerAlerts.svelte";
  import { blinkAt, frameAt, RATE } from "./catSheet";
  import { DAWN, dotsAt, greyOn, lightAt, minutesOf, placeOf } from "./focusFace";

  /**
   * Home while the study timer runs: a black window in every look, and Rika coming out of the dark, as many of her dots every
   * second, until she is whole when the focus is over. In its last minute it gets light behind her; at the end she lifts her
   * head, and any key or press brings the night back. She stays awake for the break. Dots are drawn once a second, and
   * nothing at all while nobody can see it.
   */
  let { seen, aside }: { /** Home is the page that is open. */ seen: boolean; /** Something stands in Home's line: she steps back. */ aside: boolean } = $props();
  /** She waits so long before she lifts her head; how long that takes; and how long the dark takes to have her again. In ms. */
  const WAITS = 500, RISE = 1400, SINK = 1900;
  /** How long Home goes and comes, and how long the minutes stand after the pointer's last move. */
  const COMES = 600, TOLD = 1600;

  const timer = $derived(studyTimer.result!.timer), left = $derived(studyTimer.remaining);
  const resting = $derived(timer.phase === "short_break"), paused = $derived(timer.status === "paused");
  let visible = $state(!document.hidden);
  const live = $derived(seen && visible);

  // --------------------------------------------------------------- the light
  /** The focus whose end will be seen here. */
  let watched: string | null = null;
  /** It is over, and nobody has touched anything since. */
  let morning = $state(false);
  $effect.pre(() => {
    const { phase_id, completed_phase_id } = timer;
    if (!live || !resting) {
      watched = live ? phase_id : null;
      morning = false;
    } else if (watched) {
      morning = completed_phase_id === watched;
      watched = null;
    }
  });
  // It is on its way to where it will be in a second, and so is there in time.
  const light = $derived(morning ? 1 : resting ? 0 : lightAt(paused ? left : left - 1));
  /** In s: as even as the minute goes, and dark again in two. */
  const turns = $derived(resting || left > DAWN ? 2 : 1);
  function night(event: Event) {
    if (!morning) return;
    morning = false;
    // That press was for the light, not for the timer.
    if (event instanceof KeyboardEvent && [" ", "Escape"].includes(event.key)) { event.preventDefault(); event.stopPropagation(); }
  }
  $effect(() => {
    if (!live) return;
    const release = timerAlerts.light(), covers = setTimeout(() => (stage.covered = true), COMES);
    return () => { release(); clearTimeout(covers); stage.covered = false; };
  });

  // --------------------------------------------------------------------- she
  let canvas: HTMLCanvasElement;
  let she = $state.raw<Her>();
  let wide = $state(0), high = $state(0);
  const ratio = $derived(devicePixelRatio.current ?? 1), stands = $derived(placeOf(wide, high, ratio));
  /** How far her head is up, and the count of pictures since. */
  let up = 0, beat = 0;
  /** She is on the screen: what happens now is seen to happen. */
  let here = false;
  let waits: ReturnType<typeof setTimeout> | undefined, frame = 0;
  /** Her dots one to a pixel, how many of them are lit, and what the canvas shows. */
  let small: CanvasRenderingContext2D | undefined, picture: ImageData, lit = 0, drawn = "";
  /** A tile of `from`, each dot as large as it is on the screen: the desktop app's engine would blur one that CSS makes larger. */
  function paint(from: CanvasImageSource, tile: readonly [number, number], part = [0, 0, W, H], clear = true) {
    const pen = canvas.getContext("2d")!, { pixels, shift } = stands, [x, y, wide, high] = part;
    if (clear) pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.imageSmoothingEnabled = false;
    pen.drawImage(from, tile[0] + x, tile[1] + y, wide, high, shift[0] + x * pixels, shift[1] + y * pixels, wide * pixels, high * pixels);
  }
  function dots() {
    const count = dotsAt(left, timer.duration_seconds ?? 1500, she!.order.length), name = `${count} dots`;
    if (name === drawn) return;
    drawn = name;
    small ??= Object.assign(document.createElement("canvas"), { width: W, height: H }).getContext("2d")!;
    picture ??= new ImageData(W, H);
    const cells = new Uint32Array(picture.data.buffer);
    if (!lit || count < lit) { cells.set(she!.shape); lit = 0; }
    for (; lit < count; lit++) cells[she!.order[lit]] = LIT;
    small.putImageData(picture, 0, 0);
    paint(small.canvas, [0, 0]);
  }
  function awake() {
    const at = frameAt(up, beat), blink = blinkAt(up, beat), name = `${at} ${blink}`;
    if (name === drawn) return;
    drawn = name;
    paint(she!.image, place(at - BREATHS));
    if (blink !== null) paint(she!.image, place(blink - BREATHS), [EYES.left, EYES.top, EYES.right - EYES.left + 1, EYES.bottom - EYES.top + 2].map((value) => value * TIMES), false);
  }
  function halt() {
    clearTimeout(waits);
    cancelAnimationFrame(frame);
  }
  /** Goes on from where she is: her head on its way, the next breath, or her dots. */
  function go() {
    halt();
    if (!she || !live) { here = false; return; }
    const goal = resting ? 1 : 0;
    if (!here || still()) up = goal;
    here = true;
    if (up === goal) {
      canvas.style.opacity = "";
      if (!resting) { beat = 0; return dots(); }
      awake();
      if (!still()) waits = setTimeout(() => { beat += 1; go(); }, 1000 / RATE);
      return;
    }
    waits = setTimeout(() => {
      let last = performance.now();
      frame = requestAnimationFrame(function move(now) {
        const by = Math.max(0, Math.min(50, now - last));
        last = now;
        up = resting ? Math.min(1, up + by / RISE) : Math.max(0, up - by / SINK);
        if (up === goal) return go();
        awake();
        // The dark takes her as her head sinks; then the dots begin anew.
        if (!resting) canvas.style.opacity = `${up}`;
        frame = requestAnimationFrame(move);
      });
    }, up ? 0 : WAITS);
  }
  // A canvas of another size is empty.
  $effect(() => { void stands; drawn = ""; });
  $effect(() => { void [live, resting, she, stands]; untrack(go); });
  $effect(() => { void [left, timer.duration_seconds]; if (live && !resting) untrack(() => { if (she && up === 0) dots(); }); });

  // ------------------------------------------------------------- the minutes
  let told = $state(false);
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let was: number[] | undefined;
  function moved({ clientX, clientY }: PointerEvent) {
    // The desktop app's engine tells the last place again when the page changes under the pointer.
    const same = !was || (clientX === was[0] && clientY === was[1]);
    was = [clientX, clientY];
    if (same || !live) return;
    told = true;
    clearTimeout(quiet);
    quiet = setTimeout(() => (told = false), TOLD);
  }

  onMount(() => {
    let gone = false;
    void her().then((read) => { if (!gone) she = read; });
    return () => { gone = true; halt(); clearTimeout(quiet); };
  });
</script>

<svelte:document onvisibilitychange={() => (visible = !document.hidden)} />
<svelte:window onpointermove={moved} onkeydowncapture={night} onpointerdowncapture={night} />

<!-- What the server answers late was there before: Home does not go for it. -->
<div class="focus" class:bright={light > 0.5} transition:fade={{ duration: still() || studyTimer.loads < 2 ? 0 : COMES }}
  onintrostart={(event) => event.currentTarget.classList.remove("leaves")} onoutrostart={(event) => event.currentTarget.classList.add("leaves")}>
  <i style:opacity={light} style:transition-duration={`${turns}s`}></i>
  <div bind:clientWidth={wide} bind:clientHeight={high}>
    <b class:aside><canvas bind:this={canvas} width={stands.width} height={stands.height} aria-hidden="true"
      style:width={`${stands.width / ratio}px`} style:height={`${stands.height / ratio}px`} style:left={`${stands.left}px`} style:top={`${stands.top}px`}></canvas></b>
    <p role="timer" aria-label={`${studyTimer.phase}, ${minutesOf(left)} left`} class:told={told || paused} style:color={greyOn(light)} style:transition-duration={`0.6s, ${turns}s`}>{minutesOf(left)}</p>
  </div>
</div>

<style>
  .focus {
    position: absolute;
    inset: 0;
    z-index: 4;
    background: #000;
    cursor: default;
  }
  i {
    position: absolute;
    inset: 0;
    background: #fff6e8;
    transition: opacity linear;
  }
  /* The window's part of a page that may be longer. */
  div > div {
    position: relative;
    height: 100cqh;
    overflow: hidden;
  }
  canvas {
    position: absolute;
    max-width: none;
  }
  b {
    transition: opacity 300ms ease;
  }
  .aside {
    opacity: 0.25;
  }
  p {
    position: absolute;
    right: 0;
    bottom: 18px;
    left: 0;
    max-width: none;
    margin: 0;
    font: 400 20px / 26px var(--font-ui);
    text-align: center;
    opacity: 0;
    transition: opacity ease, color linear;
  }
  .told {
    opacity: 1;
  }
  /* What is typed on Home stands over her, in the light there is, whatever the look; the rest of Home is not there. */
  .focus:not(:global(.leaves)) ~ :global(:is(.stand, .talk)) {
    z-index: 5;
    --ink: #f5f5f7;
    --muted: #86868b;
    --subtle: #86868b;
    --solid-void: #000;
  }
  .focus.bright:not(:global(.leaves)) ~ :global(:is(.stand, .talk)) {
    --ink: #141414;
    --muted: #5c5850;
    --subtle: #5c5850;
    --solid-void: #fff6e8;
  }
  :global(:root:root:root:root) .focus ~ :global(:is(.stand, .talk) [data-on-art])::before {
    content: none;
  }
  :global(.room:has(> .focus)) ~ :global(canvas) {
    z-index: 5;
  }
  .focus:not(:global(.leaves)) ~ :global(.stand > .today) {
    opacity: 0;
    visibility: hidden;
    transition: opacity 300ms ease, visibility 0s 300ms;
  }
  .focus:not(:global(.leaves)) ~ :global(:is(.cat, .edges)),
  :global(.home:has(> .room > .focus:not(.leaves)) > header) {
    visibility: hidden;
    transition: visibility 0s 600ms;
  }
  /* The line waits for a letter; its caret does not breathe unseen. */
  .focus ~ :global(.stand > .away) {
    pointer-events: none;
    & :global(u) {
      animation: none;
    }
  }
</style>
