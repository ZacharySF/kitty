<script lang="ts">
  import { untrack } from "svelte";
  import { setTex } from "../math/tex";
  import { emptyDocument, pagePainter } from "../notesCanvas";
  import type { Copying } from "./copying.svelte";
  import type { CopyLine } from "./copy";
  import { parsed, printed } from "./formula";
  import type { View } from "./wet";

  /** The right half of the screen: the page once more as print, every line level with his. A press on the line at the edge takes it away. */
  let { copying, view, width, height, ink, paper, images, epoch }: { copying: Copying; view: View; width: number; height: number; ink: string; paper: string; images: Map<string, HTMLImageElement>; epoch: number } = $props();
  const copy = $derived(copying.copy), half = $derived(width / 2);
  $effect(() => { void copying.open; untrack(() => copying.next()); });
  let canvas = $state<HTMLCanvasElement>();
  $effect(() => {
    const pen = canvas?.getContext("2d");
    if (!canvas || !pen || !copy) return;
    const ratio = window.devicePixelRatio || 1, [w, h] = [Math.ceil(half * ratio), Math.ceil(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, w, h);
    pen.setTransform(ratio * view.zoom, 0, 0, ratio * view.zoom, ratio * view.x, ratio * view.y);
    const painter = pagePainter({ ...emptyDocument(), elements: copy.drawn }, images, ink, paper, epoch);
    for (const e of copy.drawn) painter.draw(pen, e, view.zoom);
  });
  /** Puts a line on its foot, or about its middle, and keeps it as broad as his; both in parts of its own size, so a zoom moves nothing. */
  function sets(node: HTMLElement, line: CopyLine) {
    const lay = (line: CopyLine) => {
      node.style.fontSize = "";
      const size = parseFloat(getComputedStyle(node).fontSize), box = node.getBoundingClientRect(), foot = node.lastElementChild!.getBoundingClientRect().bottom - box.top;
      const fits = Math.max(0.6, Math.min(1, ((line.r - line.l) * view.zoom * 1.3) / box.width));
      node.style.setProperty("--fits", `${fits}`);
      node.style.translate = line.foot === null ? "0 -50%" : `0 ${-foot / size}em`;
    };
    lay(line);
    // The print's own letters may come a moment later.
    void document.fonts.ready.then(() => lay(line));
    return { update: lay };
  }
  /** Only the lines that are there at first come one after the other. */
  let came = $state(false);
  $effect(() => { if (copying.shown && copy) untrack(() => setTimeout(() => (came = true), 1500)); });
</script>

{#if copying.shown && copy}
  <section class="copy" aria-label="Clean copy">
    <canvas bind:this={canvas} aria-hidden="true"></canvas>
    {#each copy.lines as line, i (line.id)}
      <div class="line" use:sets={line} style:left={`${line.l * view.zoom + view.x}px`} style:top={`${(line.foot ?? (line.t + line.b) / 2) * view.zoom + view.y}px`} style:--size={`${copy.size * view.zoom}px`} style:animation-delay={came ? "0ms" : `${Math.min(i, 24) * 70}ms`}
        >{#if line.tex === null}{line.words}{:else}{@html setTex(printed(parsed(line.tex).parts))}{/if}<i></i></div>
    {/each}
    <button type="button" class="edge" aria-label="Close clean copy" title="Clean copy" onclick={() => copying.end()}></button>
  </section>
{/if}

<style>
  .copy { position: absolute; top: 0; right: 0; bottom: 0; left: 50%; z-index: 2; overflow: hidden; background: var(--solid-void); animation: come 300ms ease-out; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; animation: come 300ms ease-out both; }
  .line { position: absolute; color: var(--muted); font: 400 calc(var(--size) * var(--fits, 1)) / 1 KaTeX_Main, "Times New Roman", serif; white-space: pre; user-select: text; animation: come 300ms ease-out both; }
  .line :global(.katex) { font-size: 1em; line-height: 1; }
  .line :global(.frac-line) { border-color: currentColor; }
  .line i { display: inline-block; width: 0; height: 0; }
  @keyframes come { from { opacity: 0; } }
  .edge { position: absolute; top: 50%; right: 0; z-index: 3; display: grid; place-items: center; width: 14px; height: 64px; padding: 0; translate: 0 -50%; background: none; }
  .edge::before { width: 2px; height: 32px; background: var(--subtle); content: ""; }
  .edge:is(:hover, :focus-visible)::before { background: var(--ink); }
  @media (prefers-reduced-motion: reduce) { .copy, canvas, .line { animation: none; } }
  :global(:root[data-motion="reduced"]) :is(.copy, canvas, .line) { animation: none; }
</style>
