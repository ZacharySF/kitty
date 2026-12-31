<script lang="ts">
  import { drawn } from "../notes/drawn.svelte";
  import { dayOfPage, HIGH, WIDE, type DrawnPage } from "../notes/semester";
  import { longDay, type Meeting } from "./meeting";
  import { lastTime } from "./page.svelte";

  /**
   * What stands on the page of a class until the first stroke: its name and the day, and under them last time's page, small.
   * Pointed at, that grows; a tap opens it. Beside slides they stand at their right.
   */
  let { meeting, begun, slides, width, onopen }: {
    meeting: Meeting;
    /** The first stroke is written. */
    begun: boolean;
    /** Slides lie under the page. */
    slides: boolean;
    width: number;
    /** The page has heard the press of the tap; it was no stroke. */
    onopen: (id: number) => void;
  } = $props();
  const LARGE = 900, SMALL = 300, BESIDE = 1034, RIGHT = 84;
  /** Farther than this while it is pressed is a stroke. */
  const STROKE = 8;
  let last = $state.raw<DrawnPage | null>(null), picture = $state.raw<ImageBitmap | null>(null), canvas = $state<HTMLCanvasElement>(), small = $state<HTMLCanvasElement>(), button = $state<HTMLButtonElement>();
  /** It is pointed at; and a stroke is being written, wherever. */
  let over = $state(false), writes = $state(false);
  // It lies where one begins to write. So it takes nothing for itself, it only listens: every stroke is the page's from its first
  // point on. On a button the pen of the desktop app would be a mouse (ink/nativePen.ts).
  $effect(() => {
    if (!button || begun) return;
    const page = button.parentElement!, ends = new AbortController(), heard = { capture: true, signal: ends.signal };
    let pressed: { id: number; x: number; y: number; on: boolean } | null = null;
    const on = ({ clientX, clientY }: PointerEvent) => { const { left, top, right, bottom } = button!.getBoundingClientRect(); return clientX >= left && clientX < right && clientY >= top && clientY < bottom; };
    page.addEventListener("pointerdown", (event) => {
      pressed = event.buttons === 1 && event.target instanceof Element && event.target.matches("[data-ink]") ? { id: event.pointerId, x: event.clientX, y: event.clientY, on: on(event) } : null;
    }, heard);
    page.addEventListener("pointermove", (event) => {
      if (!event.buttons) over = on(event);
      else if (pressed?.id === event.pointerId && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) >= STROKE) { pressed = null; writes = true; }
    }, heard);
    page.addEventListener("pointerup", (event) => {
      const tapped = pressed?.id === event.pointerId && pressed.on;
      pressed = null;
      // What moved and left nothing on the page was no stroke.
      writes = false;
      if (tapped) onopen(last!.id);
    }, heard);
    page.addEventListener("pointercancel", () => { pressed = null; writes = false; }, heard);
    page.addEventListener("pointerout", ({ relatedTarget }) => { if (!(relatedTarget instanceof Node && page.contains(relatedTarget))) over = false; }, heard);
    return () => ends.abort();
  });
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
    const tiny = small.getContext("2d", { alpha: false })!;
    tiny.imageSmoothingQuality = "high";
    tiny.drawImage(half, 0, 0, small.width, small.height);
    // A line thinner than a pixel is faint: once more over itself it is as strong as it was written.
    tiny.globalCompositeOperation = tiny.getImageData(0, 0, 1, 1).data[0] < 128 ? "lighter" : "multiply";
    tiny.drawImage(small, 0, 0);
  });
  /** Where they stand; and large, the page ends before the zoom buttons. */
  const left = $derived(slides ? Math.max(60, Math.min(BESIDE, width - RIGHT - SMALL)) : 60), wide = $derived(Math.min(LARGE, width - 2 * RIGHT)), large = $derived(Math.min(left, width - RIGHT - wide));
</script>

<div class="who" class:begun={begun || writes} style:left={`${left}px`}><span>{meeting.course}</span><time>{longDay(meeting.start)}</time></div>
{#if last}
  <!-- It is as large as it gets, and shown smaller: growing it moves no other thing. -->
  <button bind:this={button} type="button" class="last" class:begun={begun || writes} class:over class:slides tabindex={begun ? -1 : 0} aria-label={`Last time, ${longDay(dayOfPage(last))}`} onclick={() => onopen(last!.id)}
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
  .last { position: absolute; top: 74px; z-index: 2; padding: 0; background: none; opacity: 0.5; transform: scale(var(--small)); transition: transform 300ms ease, opacity 300ms ease, translate 420ms ease-in, left 420ms ease-out, transform-origin 420ms ease-out; pointer-events: none; }
  .last:is(.over, :focus-visible) { opacity: 1; transform: none; }
  /* A pen that only comes to write is there before it grows. */
  .last.over { transition-delay: 120ms, 120ms, 0s, 0s, 0s; }
  .last canvas { display: block; width: 100%; height: auto; }
  .last .small { position: absolute; inset: 0; height: 100%; transition: opacity 150ms ease; }
  .last:is(.over, :focus-visible) .small { opacity: 0; }
  .last.over .small { transition-delay: 120ms; }
  :global(.canvas-stage:has(> .last.over:not(.begun)) > canvas) { cursor: pointer; }
  /* Large it lies over the slides, and they step back. */
  :global(.canvas-stage:has(> .last.slides) > canvas) { transition: opacity 300ms ease; }
  :global(.canvas-stage:has(> .last.slides:not(.begun):is(.over, :focus-visible)) > canvas) { opacity: 0; }
  /* Out over the nearer side. */
  .last.begun { translate: calc(-100% - 100px); }
  .last.begun.slides { translate: 100vw; }
</style>
