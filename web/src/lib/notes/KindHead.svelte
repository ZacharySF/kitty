<script lang="ts">
  import type { Snippet } from "svelte";
  import { provideWorkspaceContext, useWorkspaceContext, type PageHeadParts } from "../workspaceContext.svelte";

  /** The page of a kind puts its controls and menu into `head`, which Notes draws beside its own. */
  let { head, children }: { head: PageHeadParts; children: Snippet } = $props();
  const pane = useWorkspaceContext();
  provideWorkspaceContext({
    get id() { return pane.id; },
    get active() { return pane.active; },
    get head() { return head; },
    get trail() { return pane.trail; },
    setTrail: pane.setTrail,
    clearTrail: pane.clearTrail,
    get status() { return pane.status; },
    setStatus: pane.setStatus,
    openTab: pane.openTab,
    callSidebar: pane.callSidebar,
  });
</script>

{@render children()}
