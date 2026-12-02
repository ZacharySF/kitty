<script lang="ts">
  import type { Dictation } from "./dictation.svelte";
  import type { NoteFeed } from "./feed.svelte";

  /** A look's failed save or dictation (an alert), and each save said to screen readers. */
  let { feed, dictation }: { feed: NoteFeed; dictation: Dictation } = $props();
  const error = $derived(feed.error || dictation.error);
</script>

{#if error}<span class="error" role="alert">{error}</span>{/if}
<span class="sr-only" role="status">{feed.status}</span>

<style>
  .error {
    display: block;
    color: var(--error);
    font: 500 var(--fs-label) / 1.3 var(--font-ui);
  }
</style>
