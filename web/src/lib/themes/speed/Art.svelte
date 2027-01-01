<script lang="ts">
  import { holds } from "../cover/cover.svelte";
  import { paced } from "../cover/paced.svelte";
  import { stage } from "../stage.svelte";
  import { PLACES, WHEEL, cover, type Part } from "./cover";
  import { daylight } from "../daylight.svelte";

  /**
   * The cover's upper screen on every page, as wide as the window, and everything round on it turns: the wheel in its
   * own plane behind its axle, the two gears against each other, the hand of the mansion's clock. The dark sleeve by
   * night, the light one by day, melting into each other at sunrise and sunset (daylight.svelte.ts).
   */
  $effect(() => void cover.load());
  const box = (name: keyof typeof PLACES) => PLACES[name].map((value, i) => `${["left", "top", "width", "height"][i]}: calc(${value} * var(--u))`).join("; ");
</script>

{#snippet both(part: Part)}
  {#if daylight.light < 1}<div class="sheet" {@attach holds(cover.pieces!.dark.parts[part])}></div>{/if}
  {#if daylight.light > 0}<div class="sheet" style:opacity={daylight.light} {@attach holds(cover.pieces!.light.parts[part])}></div>{/if}
{/snippet}

{#if cover.pieces}
  <div class="cover" class:behind={!stage.home} class:out={stage.empty} {@attach paced(20)}>
    {@render both("ground")}
    <div class="round small" style={box("small")}>{@render both("small")}</div>
    <div class="round big" style={box("big")}>{@render both("big")}</div>
    <div class="round hand" style={box("hand")}>{@render both("hand")}</div>
    <div class="plane" style="{box('wheel')}; transform: rotate({WHEEL.lean}deg) scale({(2 * WHEEL.x) / PLACES.wheel[2]}, 1)"><div class="round wheel sheet">{@render both("wheel")}</div></div>
    <div style={box("axle")}>{@render both("axle")}</div>
  </div>
{/if}

<style>
  .cover {
    --side: max(100vw, 100vh);
    --u: calc(var(--side) / 1536);
    top: 0;
    left: calc(50vw - var(--side) / 2);
    width: var(--side);
    height: var(--side);
    transition: opacity 0.5s ease;
  }
  .behind {
    opacity: 0.4;
  }
  .out {
    opacity: 0;
    visibility: hidden;
    transition: opacity 0.5s ease, visibility 0s 0.5s;
  }
  div {
    position: absolute;
  }
  .sheet {
    inset: 0;
  }
  .sheet > :global(canvas) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .round {
    animation: turn 60s linear infinite;
  }
  .big {
    animation: turn 95s linear infinite reverse;
  }
  .wheel {
    animation-duration: 48s;
  }
  @keyframes turn {
    to {
      rotate: 360deg;
    }
  }
</style>
