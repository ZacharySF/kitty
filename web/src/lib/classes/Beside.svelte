<script lang="ts">
  import { drawn } from "../notes/drawn.svelte";
  import { dayOfPage, HIGH, WIDE, type DrawnPage } from "../notes/semester";
  import { longDay, type Meeting } from "./meeting";
  import { lastTime } from "./page.svelte";

  /**
   * What stands on the page of a class until the first stroke: its name and the day, and under them last time's page, small.
   * Pointed at, that grows; a press opens it. Beside slides they stand at their right.
   */
  let { meeting, begun, slides, width, onopen, onwrite }: {
    meeting: Meeting;
    /** The first stroke is written. */
    begun: boolean;
    /** Slides lie under the page. */
    slides: boolean;
    width: number;
    onopen: (id: number) => void;
    /** A stroke begins on it: it is in the way, and what is written is for the page. */
    onwrite: (event: PointerEvent) => void;
  } = $props();
  const LARGE = 900, SMALL = 300, BESIDE = 1034, RIGHT = 84;
  /** Farther than this while it is pressed is a stroke. */
  const STROKE = 8;
  let pressed: PointerEvent | null = null, wrote = false;
  function moves(event: PointerEvent) {
    if (!pressed || event.pointerId !== pressed.pointerId || Math.hypot(event.clientX - pressed.clientX, event.clientY - pressed.clientY) < STROKE) return;
    wrote = true;
    onwrite(pressed);
    pressed = null;
  }
  let last = $state.raw<DrawnPage | null>(null), picture = $state.raw<ImageBitmap | null>(null), canvas = $state<HTMLCanvasElement>(), small = $state<HTMLCanvasElement>();
  $effect(() => {
    let gone = false;
    void lastTime(meeting).then(async (page) => {
      const blob = page && (await drawn.picture(page)), image = blob && (await createImageBitmap(blob));
      if (gone) return image?.close();
      [last, picture] = [image ? page : null, image];
    }, () => { /* The page is as good without it. */ });
    return () => { gone = true; };
  });
  $effect(() => {
    if (!canvas || !small || !picture) return;
    canvas.getContext("2d", { alpha: false })!.drawImage(picture, 0, 0);
    // Thin lines get lost when a large picture is only shown smaller: at rest there is one of that size, drawn in two steps.
    const half = document.createElement("canvas"), pen = half.getContext("2d", { alpha: false })!, ratio = window.devicePixelRatio || 1;
    [half.width, half.height] = [WIDE / 2, Math.round(HIGH / 2)];
    pen.imageSmoothingQuality = "high";
    pen.drawImage(picture, 0, 0, half.width, half.height);
    [small.width, small.height] = [Math.round(SMALL * ratio), Math.round((SMALL * HIGH * ratio) / WIDE)];
    const over = small.getContext("2d", { alpha: false })!;
    over.imageSmoothingQuality = "high";
    over.drawImage(half, 0, 0, small.width, small.height);
    // A line thinner than a pixel is faint: once more over itself it is as strong as it was written.
    over.globalCompositeOperation = over.getImageData(0, 0, 1, 1).data[0] < 128 ? "lighter" : "multiply";
    over.drawImage(small, 0, 0);
  });
  /** Where they stand; and large, the page ends before the zoom buttons. */
  const left = $derived(slides ? Math.max(60, Math.min(BESIDE, width - RIGHT - SMALL)) : 60), wide = $derived(Math.min(LARGE, width - 2 * RIGHT)), large = $derived(Math.min(left, width - RIGHT - wide));
</script>

<div class="who" class:begun style:left={`${left}px`}><span>{meeting.course}</span><time>{longDay(meeting.start)}</time></div>
{#if last}
  <!-- It is as large as it gets, and shown smaller: growing it moves no other thing. -->
  <button type="button" class="last" class:begun class:slides tabindex={begun ? -1 : 0} aria-label={`Last time, ${longDay(dayOfPage(last))}`} onclick={() => { if (!wrote) onopen(last!.id); }}
    onpointerdown={(event) => { wrote = false; pressed = event.button === 0 ? event : null; }} onpointermove={moves} onpointerup={() => { pressed = null; }} onpointercancel={() => { pressed = null; }}
    style:left={`${large}px`} style:width={`${wide}px`} style:--small={SMALL / wide} style:transform-origin={`${(left - large) / (1 - SMALL / wide)}px 0`}>
    <canvas bind:this={canvas} width={WIDE} height={HIGH}></canvas>
    <canvas class="small" bind:this={small}></canvas>
  </button>
{/if}

<style>
  .who { position: absolute; top: 36px; z-index: 2; display: flex; align-items: baseline; gap: 12px; color: var(--subtle); white-space: nowrap; pointer-events: none; transition: opacity 600ms ease, left 420ms ease-out; }
  .who span { font-size: 15px; line-height: 21.75px; }
  .who time { font-size: 13px; line-height: 18px; }
  .who.begun { opacity: 0; }
  .last { position: absolute; top: 74px; z-index: 2; padding: 0; background: none; opacity: 0.5; transform: scale(var(--small)); transition: transform 300ms ease, opacity 300ms ease, translate 420ms ease-in, left 420ms ease-out, transform-origin 420ms ease-out; }
  .last:is(:hover, :focus-visible) { opacity: 1; transform: none; }
  .last canvas { display: block; width: 100%; height: auto; }
  .last .small { position: absolute; inset: 0; height: 100%; transition: opacity 150ms ease; }
  .last:is(:hover, :focus-visible) .small { opacity: 0; }
  /* Large it lies over the slides, and they step back. */
  :global(.canvas-stage:has(> .last.slides) > canvas) { transition: opacity 300ms ease; }
  :global(.canvas-stage:has(> .last.slides:not(.begun):is(:hover, :focus-visible)) > canvas) { opacity: 0; }
  /* Out over the nearer side. */
  .last.begun { translate: calc(-100% - 100px); pointer-events: none; }
  .last.begun.slides { translate: 100vw; }
</style>
