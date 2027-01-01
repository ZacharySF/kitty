<script lang="ts">
  import { holds } from "../cover/cover.svelte";
  import { stage } from "../stage.svelte";
  import { cover } from "./cover";

  /** The cover, as wide as the window and two screens tall: Home stands under the horns, every other page down at the
   *  mansion, and it glides between. */
  $effect(() => void cover.load());
</script>

{#if cover.pieces}
  <div class:below={!stage.home} class:behind={stage.view === "calendar"} class:out={stage.empty} {@attach holds(cover.pieces.picture)}></div>
{/if}

<style>
  div {
    /* Two screens tall in a narrow window too, where that is more than its width. */
    --side: max(100vw, 140vh);
    position: absolute;
    top: 0;
    left: calc(50vw - var(--side) / 2);
    width: var(--side);
    height: var(--side);
    transition: transform 0.8s cubic-bezier(0.65, 0, 0.35, 1), opacity 0.8s ease;
    will-change: transform;
  }
  div > :global(canvas) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .below {
    transform: translateY(calc(100vh - var(--side)));
  }
  /* The week leads. */
  .behind {
    opacity: 0.38;
  }
  .out {
    opacity: 0;
  }
</style>
