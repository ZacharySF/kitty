<script lang="ts">
  import type { UpNext } from "./upNext.svelte";

  /** What an Up next look says instead of its items: a failure, that it is reading, or that nothing is due. */
  let { data }: { data: UpNext } = $props();
</script>

{#if data.error}
  <span class="note" role="alert">{data.error}</span>
{:else if !data.rows}
  <span class="note" role="status">Reading what's next…</span>
{:else if !data.rows.length}
  <span class="note">Nothing due this week.</span>
{/if}

<style>
  .note {
    display: block;
    color: var(--tile-muted);
    font: 400 var(--fs-control, 14px) / 1.4 var(--font-ui);
  }
</style>
