<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * A mock drawn at the app's own size (1568×942 by default) and scaled to the room it has,
   * so side by side and actual size show the same picture. Decorative: the label names it.
   */
  let { width = 1568, height = 942, label, plain = false, children }: {
    width?: number;
    height?: number;
    label?: string;
    /** No frame and no backdrop: a mock nested inside another mock. */
    plain?: boolean;
    children: Snippet;
  } = $props();
  let room = $state(0);
  const scale = $derived(room / width);
</script>

<div class="screen" class:plain bind:clientWidth={room} style:height={`${height * scale}px`} role={label ? "img" : undefined} aria-label={label}>
  {#if room}
    <div class="stage" inert aria-hidden="true" style:width={`${width}px`} style:height={`${height}px`} style:transform={`scale(${scale})`}>
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .screen {
    position: relative;
    width: 100%;
    overflow: hidden;
    border-radius: var(--r-menu);
    outline: 1px solid var(--hairline);
  }
  .screen.plain {
    border-radius: 0;
    outline: 0;
  }
  .stage {
    position: absolute;
    top: 0;
    left: 0;
    overflow: hidden;
    transform-origin: 0 0;
    background: var(--backdrop, none), var(--solid-void, var(--canvas));
    color: var(--ink);
    font-size: 13px;
    line-height: 1.42;
  }
  .plain .stage {
    background: transparent;
  }
</style>
