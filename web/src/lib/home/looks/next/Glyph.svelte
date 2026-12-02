<script lang="ts">
  /** The control glyphs Up next's looks draw, in currentColor: done, later, add, start and open. */
  let { name, size = 18 }: { name: "check" | "later" | "plus" | "play" | "open"; size?: number } = $props();
</script>

<svg class="glyph" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
  {#if name === "play"}<path class="solid" d="M8 5.5v13l10.5-6.5Z" />
  {:else if name === "later"}<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7.5V12l3 2" />
  {:else if name === "plus"}<path d="M12 5v14M5 12h14" />
  {:else if name === "open"}<path d="m9 6 6 6-6 6" />
  {:else}<path d="m5 12.5 4.5 4.5L19 7" />
  {/if}
</svg>

<style>
  .glyph {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .solid {
    fill: currentColor;
    stroke: none;
  }
</style>
