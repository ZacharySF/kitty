<script lang="ts">
  import { holds } from "../cover/cover.svelte";
  import { stage } from "../stage.svelte";
  import { cover } from "./cover";
  import { flowing, type Sky } from "./sky";

  /** The cover's upper screen on every page, as wide as the window: its marbled sky flows slowly while orb, dragon and
   *  horse hold still. */
  $effect(() => void cover.load());

  let width = $state(0), height = $state(0);
  let sky = $state.raw<Sky | null>(null);
  const flows = (sheet: HTMLCanvasElement) => {
    const { flow } = cover.pieces!;
    const made = flowing(sheet, flow.cover, flow.sky);
    sky = made;
    return () => { made?.end(); sky = null; };
  };
  $effect(() => { if (width && height) sky?.resize(width, height, Math.max(width, height)); });
  $effect(() => sky?.play(!stage.waits && !stage.empty));
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} />
{#if cover.pieces}
  <div class:behind={!stage.home} class:out={stage.empty}>
    <div class="cover" {@attach holds(cover.pieces.picture)}></div>
    <canvas {@attach flows}></canvas>
  </div>
{/if}

<style>
  div,
  canvas {
    position: absolute;
    inset: 0;
  }
  div {
    transition: opacity 0.5s ease;
  }
  .behind {
    opacity: 0.35;
  }
  .out {
    opacity: 0;
  }
  .cover {
    --side: max(100vw, 100vh);
    right: auto;
    bottom: auto;
    left: calc(50vw - var(--side) / 2);
    width: var(--side);
    height: var(--side);
  }
  .cover > :global(canvas) {
    display: block;
    width: 100%;
    height: 100%;
  }
  canvas {
    width: 100%;
    height: 100%;
  }
</style>
