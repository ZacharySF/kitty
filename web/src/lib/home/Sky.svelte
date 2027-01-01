<script lang="ts">
  import { onMount } from "svelte";
  import { THEME_EVENT } from "../themes";
  import { SKY } from "./sky";

  /** The real sky around the constellation Felis, where Rika lies: still points, drawn once, and again when the page's size or the theme changes. */
  let { foot }: { /** How far the cat's feet are from the foot of the page, in px. */ foot: number } = $props();
  let canvas: HTMLCanvasElement;
  function draw() {
    const { clientWidth: wide, clientHeight: high } = canvas, ratio = devicePixelRatio || 1;
    // Not shown under this theme.
    if (!wide) return;
    canvas.width = Math.round(wide * ratio);
    canvas.height = Math.round(high * ratio);
    const pen = canvas.getContext("2d")!;
    pen.setTransform(ratio, 0, 0, ratio, wide * ratio / 2, (high - foot) * ratio);
    pen.fillStyle = getComputedStyle(canvas).color;
    for (const { x, y, radius, light } of SKY) {
      pen.globalAlpha = light;
      pen.beginPath();
      pen.arc(x, y, radius, 0, 7);
      pen.fill();
    }
  }
  onMount(() => {
    const watch = new ResizeObserver(draw);
    watch.observe(canvas);
    window.addEventListener(THEME_EVENT, draw);
    return () => { watch.disconnect(); window.removeEventListener(THEME_EVENT, draw); };
  });
</script>

<canvas bind:this={canvas} aria-hidden="true"></canvas>

<style>
  canvas {
    position: absolute;
    inset: 0;
    display: none;
    width: 100%;
    height: 100%;
    color: var(--ink);
    pointer-events: none;
  }
  /* On a dark look without art of its own. */
  :global(:root[data-scheme="dark"]:is([data-theme="kitty"], :not([data-theme-motif]))) canvas {
    display: block;
  }
</style>
