<script lang="ts">
  import { still } from "../motion";
  import { GRAPH, type Asking, type Graph } from "./asking.svelte";
  import { pullable } from "./dragOff";
  import type { XY } from "./shapes";
  import type { View } from "./wet";

  /** Axes and a curve that grow beside a formula, and its numbers, which can be pulled up and down. */
  let { asking, graph, view, left, top, shown }: { asking: Asking; graph: Graph; view: View; left: number; top: number; shown: boolean } = $props();
  const GROWS = 500;
  let canvas = $state<HTMLCanvasElement>(), grown = $state(still() ? 1 : 0), moved = $state<[number, number]>([0, 0]);
  // The letters a pulled number is set in are there when it is.
  void document.fonts.load("40px KaTeX_Main", "3");
  $effect(() => {
    if (!shown || still()) return;
    let frame = 0;
    const began = performance.now(), step = () => { const u = Math.min(1, (performance.now() - began) / GROWS); grown = u; if (u < 1) frame = requestAnimationFrame(step); };
    step();
    return () => cancelAnimationFrame(frame);
  });
  $effect(() => {
    const pen = canvas?.getContext("2d");
    if (!pen || !canvas) return;
    const ratio = window.devicePixelRatio || 1, tone = (name: string) => getComputedStyle(canvas!).getPropertyValue(name).trim();
    if (canvas.width !== GRAPH.w * ratio || canvas.height !== GRAPH.h * ratio) { canvas.width = GRAPH.w * ratio; canvas.height = GRAPH.h * ratio; }
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, GRAPH.w, GRAPH.h);
    pen.globalAlpha = Math.min(1, grown * 4);
    pen.lineCap = pen.lineJoin = "round";
    const draw = (lines: readonly XY[][], color: string, width: number, part: number, down = false) => {
      pen.save();
      pen.beginPath();
      // It grows from left to right, the axis that stands from the foot up.
      if (down) pen.rect(0, GRAPH.h * (1 - part), GRAPH.w, GRAPH.h); else pen.rect(0, 0, GRAPH.w * part, GRAPH.h);
      pen.clip();
      pen.beginPath();
      for (const line of lines) line.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
      pen.strokeStyle = color;
      pen.lineWidth = width;
      pen.stroke();
      pen.restore();
    };
    const { across, up } = graph.axes, axes = Math.min(1, grown * 2);
    draw(across, tone("--axes"), 1, axes);
    draw(up, tone("--axes"), 1, axes, true);
    draw(graph.other, tone("--grey"), 1, grown);
    draw(graph.lines, tone("--read"), 2, grown);
  });
  const onScreen = ({ l, t, r, b }: { l: number; t: number; r: number; b: number }) => ({ l: l * view.zoom + view.x, t: t * view.zoom + view.y, w: (r - l) * view.zoom, h: (b - t) * view.zoom });
  let held = $state<{ i: number; y: number; from: number } | null>(null);
  function take(event: PointerEvent, i: number, from: number) {
    if (event.button) return;
    event.preventDefault();
    event.stopPropagation();
    try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); } catch { /* Moves outside of it are missed. */ }
    held = { i, y: event.clientY, from };
  }
  function keydown(event: KeyboardEvent, i: number, value: number) {
    const way = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (!way) return;
    event.preventDefault();
    event.stopPropagation();
    asking.pull(i, way * 26, value);
  }
</script>

<div class="graph" class:shown role="img" aria-label="Its curve" style:left={`${left + moved[0]}px`} style:top={`${top + moved[1]}px`} style:width={`${GRAPH.w}px`} style:height={`${GRAPH.h}px`}
  use:pullable={{ move: (dx, dy) => (moved = [dx, dy]), drop: (dx, dy) => asking.keepGraph(left + dx, top + dy) }}><canvas bind:this={canvas}></canvas></div>
{#each asking.pulls as { i, room, value, changed, text } (i)}
  {@const at = onScreen(room)}
  <div class="pull" role="slider" tabindex="0" aria-label="Number in the formula" aria-valuenow={value} aria-orientation="vertical" style:left={`${at.l - 8}px`} style:top={`${at.t - 8}px`} style:width={`${at.w + 16}px`} style:height={`${at.h + 16}px`}
    onpointerdown={(event) => take(event, i, value)} onpointermove={(event) => { if (held?.i === i) asking.pull(i, held.y - event.clientY, held.from); }} onpointerup={() => (held = null)} onpointercancel={() => (held = null)}
    onkeydown={(event) => keydown(event, i, value)}>
    {#if changed}<svg aria-hidden="true"><text x="50%" y={at.h + 8} font-size={at.h / 0.66}>{text}</text></svg>{/if}
  </div>
{/each}

<style>
  .graph { --axes: color-mix(in srgb, var(--ink) 28%, var(--solid-void)); position: absolute; z-index: 2; opacity: 0; cursor: grab; touch-action: none; }
  .graph.shown { opacity: 1; }
  .graph:active { cursor: grabbing; }
  canvas { display: block; width: 100%; height: 100%; pointer-events: none; }
  .pull { position: absolute; z-index: 2; border-radius: 4px; cursor: ns-resize; touch-action: none; }
  svg { display: block; overflow: visible; width: 100%; height: 100%; pointer-events: none; }
  text { fill: var(--read); font-family: KaTeX_Main, serif; text-anchor: middle; }
</style>
