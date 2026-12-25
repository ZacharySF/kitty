<script lang="ts">
  import type { Look } from "./desk.svelte";
  import type { Page } from "./types";

  /** How long simulated recruiters look: blue for a glance, then orange, red for the longest; nothing where fewer than one in five looked. */
  let { look, page, at }: { look: Look; page: Page; at: number } = $props();
  const COLD = [58, 124, 196], WARM = [232, 146, 40], HOT = [222, 64, 38];
  let canvas: HTMLCanvasElement;
  const picture = $derived(look.picture ?? look.seen?.picture);

  $effect(() => {
    const pen = canvas.getContext("2d");
    if (!picture || !pen) return;
    const { heat, mask, cell, tops } = picture;
    // One pixel to a cell of the simulation, which the browser smooths out over the page.
    const width = (canvas.width = heat.width);
    const height = (canvas.height = Math.round(page.size[1] / cell));
    const image = pen.createImageData(width, height);
    const first = Math.round(tops[at] / cell) * width;
    for (let i = 0; i < width * height; i++) {
      const level = Math.min(1, heat.dwell[first + i] / heat.peak);
      const shown = Math.min(1, Math.max(0, (heat.seen[first + i] - 0.2) / 0.12)) * mask[first + i];
      if (!(shown > 0)) continue;
      const [from, to, t] = level < 0.5 ? [COLD, WARM, level * 2] : [WARM, HOT, level * 2 - 1];
      for (let k = 0; k < 3; k++) image.data[i * 4 + k] = from[k] + (to[k] - from[k]) * t;
      image.data[i * 4 + 3] = 255 * shown * (0.2 + 0.5 * level);
    }
    pen.putImageData(image, 0, 0);
  });
</script>

<canvas bind:this={canvas} aria-hidden="true" style:width={picture && `${((picture.heat.width * picture.cell) / page.size[0]) * 100}%`}></canvas>
{#if look.eye?.page === at}<i style:left={`${(look.eye.x / page.size[0]) * 100}%`} style:top={`${(look.eye.y / page.size[1]) * 100}%`}></i>{/if}

<style>
  canvas {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    mix-blend-mode: multiply;
    pointer-events: none;
  }
  i {
    position: absolute;
    width: 14px;
    height: 14px;
    margin: -7px 0 0 -7px;
    border: 2px solid #fff;
    border-radius: 50%;
    background: #d8542a;
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.4);
  }
</style>
