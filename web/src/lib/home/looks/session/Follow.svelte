<script lang="ts">
  /** While a session is pinned (Settings → AI → Usage), the way back to following the latest. */
  let { onclick }: { onclick: () => void } = $props();
</script>

<button type="button" class="text-button follow" {onclick}>Follow latest</button>

<style>
  .follow {
    position: relative;
    z-index: 1;
    flex: none;
    color: var(--tile-accent-ink);
    font-size: var(--fs-label);
  }
</style>
