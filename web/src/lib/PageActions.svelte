<script lang="ts">
  import type { Snippet } from "svelte";
  import { usePageActions } from "./workspaceContext.svelte";

  /** What a page puts at the right of its header: its controls, the one primary action last. */
  let { children }: { children: Snippet } = $props();
  usePageActions(() => children);
</script>
