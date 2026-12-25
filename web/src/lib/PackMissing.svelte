<script lang="ts">
  import EmptyState from "./EmptyState.svelte";
  import type { View } from "./workspace";

  /** A page whose module is on but whose pack (download) this process lacks: how to get it. */
  let { id, label, onview }: { id: string; label: string; onview: (view: View) => void } = $props();
  function download() {
    onview("settings");
    if (location.hash === "#settings") history.replaceState(history.state, "", "#settings/modules");
  }
</script>

<div class="missing" data-pack-missing={id}>
  <EmptyState title={`${label} isn't installed`}>
    <p>Download it, then restart.</p>
    {#snippet actions()}<button type="button" class="button primary" onclick={download}>Download</button>{/snippet}
  </EmptyState>
</div>

<style>
  .missing {
    display: grid;
    place-items: center;
    min-height: 100%;
  }
</style>
