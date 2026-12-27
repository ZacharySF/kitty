<script lang="ts">
  import type { Look } from "./desk.svelte";
  import { paint } from "./eyes";
  import type { Page } from "./types";

  /** How long simulated recruiters look at one page. */
  let { look, page, at }: { look: Look; page: Page; at: number } = $props();
  let canvas: HTMLCanvasElement;
  const picture = $derived(look.picture ?? look.seen?.picture);
  $effect(() => {
    if (picture) paint(canvas, picture, page.size[1], at);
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
