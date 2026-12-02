<script lang="ts">
  /** The few glyphs the Focus looks draw, in currentColor: solid transport controls, line timer and cup. */
  let { name, size = 20 }: { name: "play" | "pause" | "stop" | "timer" | "cup" | "check"; size?: number } = $props();
</script>

<svg class="glyph" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
  {#if name === "play"}<path class="solid" d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2Z" />
  {:else if name === "pause"}<rect class="solid" x="6" y="5" width="4.2" height="14" rx="1.4" /><rect class="solid" x="13.8" y="5" width="4.2" height="14" rx="1.4" />
  {:else if name === "stop"}<rect class="solid" x="6.5" y="6.5" width="11" height="11" rx="2.2" />
  {:else if name === "check"}<path d="m5 12.5 4.5 4.5L19 7.5" />
  {:else if name === "timer"}<circle cx="12" cy="13.5" r="7.5" /><path d="M12 13.5V9.5M9.5 2.5h5M12 2.5V6M18.5 6.5l1.5-1.5" />
  {:else}<path d="M4 10h12.5v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-4ZM16.5 11.5h1.2a2.5 2.5 0 0 1 0 5h-1.6M8 3.5v3M12 3.5v3" />
  {/if}
</svg>

<style>
  .glyph {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .solid {
    fill: currentColor;
    stroke: none;
  }
</style>
