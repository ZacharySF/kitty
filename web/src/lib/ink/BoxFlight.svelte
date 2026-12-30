<script lang="ts">
  import { onMount } from "svelte";
  import { drawInk, isStroke, type Bounds, type CanvasElement } from "../notesCanvas";
  import type { XY } from "./shapes";
  import type { View } from "./wet";

  /**
   * What is seen of a box that was just drawn: its lines snap straight, blink once, and a copy of what it holds glides to the
   * sheet. The page and the sheet have it already; this only lies over them, and can be ended at any time.
   */
  let { lines, colour, box, elements, at, view, paper, open, land, onend }: {
    /** The strokes as they were drawn, on the page. */
    lines: XY[][];
    colour: string;
    box: CanvasElement;
    elements: CanvasElement[];
    /** The room of what it holds. */
    at: Bounds;
    view: View;
    paper: string;
    /** Slides the sheet in. */
    open: () => void;
    /** Where the copy comes to lie, on the screen. */
    land: () => DOMRect | undefined;
    onend: () => void;
  } = $props();
  const SNAPS = 160, BLINKS = 380, SLIDES = 320, GLIDES = 560;
  let frame = $state<SVGPathElement>(), layer = $state<HTMLDivElement>(), copy = $state<HTMLCanvasElement>();
  const onScreen = ([x, y]: XY): XY => [x * view.zoom + view.x, y * view.zoom + view.y];
  /** Each point goes to the nearest place on the box's edge. */
  function onEdge([x, y]: XY): XY {
    const [l, t, r, b] = [box.x, box.y, box.x + box.w, box.y + box.h], cx = Math.max(l, Math.min(r, x)), cy = Math.max(t, Math.min(b, y)), away = [cx - l, r - cx, cy - t, b - cy], least = Math.min(...away);
    return least === away[0] ? [l, cy] : least === away[1] ? [r, cy] : least === away[2] ? [cx, t] : [cx, b];
  }
  const pathOf = (part: number) => lines.map((line) => line.map((p, i) => {
    const to = onEdge(p), [x, y] = onScreen([p[0] + (to[0] - p[0]) * part, p[1] + (to[1] - p[1]) * part]);
    return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join("")).join("");
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  onMount(() => {
    let over = false;
    void (async () => {
      const began = performance.now();
      if (lines.length) await new Promise<void>((done) => {
        const step = () => {
          if (over || !frame) return done();
          const u = Math.min(1, (performance.now() - began) / SNAPS);
          frame.setAttribute("d", pathOf(1 - (1 - u) ** 3));
          if (u < 1) requestAnimationFrame(step); else done();
        };
        step();
      });
      if (over) return;
      // Straight, it is drawn as the page draws it: with its round corners.
      const [x, y] = onScreen([box.x, box.y]), [w, h] = [box.w * view.zoom, box.h * view.zoom], r = Math.min(10 * view.zoom, w / 2, h / 2);
      frame?.setAttribute("d", `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`);
      frame?.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], { duration: BLINKS, easing: "ease-in-out" });
      await wait(BLINKS);
      if (over) return;
      open();
      await wait(SLIDES);
      const to = over ? undefined : land(), from = layer?.getBoundingClientRect();
      if (!to || !from || !copy) return onend();
      draw(copy);
      const [left, top] = onScreen([at.x, at.y]), scale = (to.width - 8) / (at.w * view.zoom);
      await copy.animate([{ transform: `translate(${left}px, ${top}px)` }, { transform: `translate(${to.left - from.left + 4}px, ${to.top - from.top + 4}px) scale(${scale})` }],
        { duration: GLIDES, easing: "cubic-bezier(0.645, 0.045, 0.355, 1)", fill: "forwards" }).finished.catch(() => {});
      if (!over) onend();
    })();
    return () => { over = true; };
  });
  function draw(canvas: HTMLCanvasElement) {
    const ratio = window.devicePixelRatio || 1, scale = view.zoom * ratio, ctx = canvas.getContext("2d")!;
    canvas.width = Math.min(4096, Math.ceil(at.w * scale));
    canvas.height = Math.min(4096, Math.ceil(at.h * scale));
    canvas.style.width = `${canvas.width / ratio}px`;
    ctx.setTransform(scale, 0, 0, scale, -at.x * scale, -at.y * scale);
    for (const e of elements) if (isStroke(e)) drawInk(ctx, e, paper, view.zoom);
  }
</script>

<div class="flight" bind:this={layer} aria-hidden="true">
  <svg><path bind:this={frame} style:--from={colour} style:--to={box.color} stroke-width={box.width * view.zoom} /></svg>
  <canvas bind:this={copy}></canvas>
</div>

<style>
  .flight { position: absolute; inset: 0; z-index: 4; overflow: hidden; pointer-events: none; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  path { fill: none; stroke: var(--to); stroke-linecap: round; stroke-linejoin: round; animation: tint 160ms ease-out; }
  @keyframes tint { from { stroke: var(--from); } }
  canvas { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
</style>
