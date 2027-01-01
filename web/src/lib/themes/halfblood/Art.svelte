<script lang="ts">
  import { holds } from "../cover/cover.svelte";
  import { paced } from "../cover/paced.svelte";
  import { stage } from "../stage.svelte";
  import { FLAMES, cover } from "./cover";

  /** The cover's upper screen on every page, as wide as the window: the sun's flames go once round its face in 80 s, the
   *  painted sky drifts a little to the right and back in a minute, and everything else holds still. */
  $effect(() => void cover.load());
</script>

{#if cover.pieces}
  <div class="all" class:behind={!stage.home} class:out={stage.empty} {@attach paced(20)}>
    <div class="cover">
      <div class="sky" {@attach holds(cover.pieces.sky)}></div>
      <div class="flames" style="left: calc({FLAMES[0]} * var(--u)); top: calc({FLAMES[1]} * var(--u)); width: calc({FLAMES[2]} * var(--u))" {@attach holds(cover.pieces.flames)}></div>
      <div {@attach holds(cover.pieces.held)}></div>
    </div>
  </div>
{/if}

<style>
  div {
    position: absolute;
  }
  .all {
    inset: 0;
    overflow: hidden;
    transition: opacity 0.5s ease;
  }
  /* The white frame at the window's sides sinks into the ground. */
  .all::after {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, var(--solid-void), color-mix(in srgb, var(--solid-void) 82%, transparent) 55px, transparent 150px calc(100% - 150px), color-mix(in srgb, var(--solid-void) 82%, transparent) calc(100% - 55px), var(--solid-void));
    content: "";
  }
  .behind {
    opacity: 0.36;
  }
  .out {
    visibility: hidden;
    opacity: 0;
    transition: opacity 0.5s ease, visibility 0s 0.5s;
  }
  .cover {
    --side: max(100vw, 100vh);
    --u: calc(var(--side) / 1536);
    left: calc(50vw - var(--side) / 2);
    width: var(--side);
  }
  .cover > div {
    width: 100%;
  }
  .cover :global(canvas) {
    display: block;
    width: 100%;
  }
  .sky {
    animation: drift 30s ease-in-out infinite alternate;
  }
  .cover > .flames {
    animation: turn 80s linear infinite;
  }
  @keyframes drift {
    to {
      transform: translateX(calc(40 * var(--u)));
    }
  }
  @keyframes turn {
    to {
      rotate: 360deg;
    }
  }
</style>
