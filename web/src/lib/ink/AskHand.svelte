<script lang="ts">
  import { untrack } from "svelte";
  import { still } from "../motion";
  import { penFor, type Asking, type HandLine } from "./asking.svelte";
  import { pullable } from "./dragOff";
  import { INKS } from "./inks";
  import { ROW, Trace, rows, type Dabs } from "./nibs";
  import { fillShape, fillsOf } from "./paint";

  /** What Rika says in his hand, written stroke by stroke, three times as fast as he writes. */
  let { asking, lines, left, top, hangs, text }: {
    asking: Asking;
    lines: readonly HandLine[];
    left: number;
    top: number;
    /** It stands under a curve, not about its middle. */
    hangs: boolean;
    /** The same as print, for a screen reader. */
    text: string;
  } = $props();
  const FASTER = 3, PAUSE = 260, EDGE = 6;
  const first = $derived(lines[0]), last = $derived(lines[lines.length - 1]), wide = $derived(Math.max(...lines.map(({ w }) => w)) + 2 * EDGE), high = $derived(first.top + last.y + Math.max(...lines.map(({ bottom }) => bottom)) + 2 * EDGE);
  /** From the top of the picture to the foot of the first line. */
  const foot = $derived(first.top + EDGE);
  $effect(() => { const size = { w: wide, h: high }; untrack(() => asking.settle(size, false)); });
  let canvas = $state<HTMLCanvasElement>(), moved = $state<[number, number]>([0, 0]);
  $effect(() => {
    const on = canvas, pen = on?.getContext("2d");
    if (!on || !pen) return;
    const ratio = window.devicePixelRatio || 1, color = getComputedStyle(on).getPropertyValue("--read").trim();
    let clock = 0;
    const strokes = lines.flatMap((line) => {
      const from = clock, own = line.strokes.map((stroke) => ({ y: line.y, dabs: new Trace("even", penFor(line.size), 1).update(stroke.samples, true).dabs as Dabs, from: from + stroke.from, to: from + stroke.to }));
      clock = own[own.length - 1].to + PAUSE;
      return own;
    });
    on.width = Math.ceil(wide * ratio);
    on.height = Math.ceil(high * ratio);
    const draw = (now: number) => {
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, wide, high);
      for (const { y, dabs, from, to } of strokes) {
        if (now <= from) continue;
        const count = Math.max(1, Math.ceil(rows(dabs) * Math.min(1, (now - from) / (to - from))));
        pen.setTransform(ratio, 0, 0, ratio, EDGE * ratio, (foot + y) * ratio);
        fillShape(pen, { fills: fillsOf(count * ROW === dabs.length ? dabs : dabs.slice(0, count * ROW), INKS.even.flat && { start: true, end: true }), middle: null }, color, "even", 1, { x: 0, y: 0 });
      }
    };
    let frame = 0;
    const began = performance.now(), step = () => { const now = still() ? clock : (performance.now() - began) * FASTER; draw(now); if (now < clock) frame = requestAnimationFrame(step); };
    step();
    return () => cancelAnimationFrame(frame);
  });
  const y = $derived(hangs ? top : top - high / 2);
</script>

<div class="hand" role="status" style:left={`${left - EDGE + moved[0]}px`} style:top={`${y + moved[1]}px`} style:width={`${wide}px`} style:height={`${high}px`}
  use:pullable={{ move: (dx, dy) => (moved = [dx, dy]), drop: (dx, dy) => asking.keepHand(left + dx, y + foot + dy) }}>
  <canvas bind:this={canvas} aria-hidden="true"></canvas><span class="sr-only">{text}</span>
</div>

<style>
  .hand { position: absolute; z-index: 2; cursor: grab; touch-action: none; }
  .hand:active { cursor: grabbing; }
  canvas { display: block; width: 100%; height: 100%; pointer-events: none; }
</style>
