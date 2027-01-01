<script lang="ts">
  import type { Snippet } from "svelte";
  import { provideWorkspaceContext, type PageHeadParts, type WorkspaceTrail } from "../workspaceContext.svelte";

  /** The resumes and nothing else of rika!: for a window of their own, and for the editor that runs without it. */
  let { children }: { children: Snippet } = $props();
  const head = $state<PageHeadParts>({ tabs: null, list: null, menu: [], actions: null });
  const trail: WorkspaceTrail = { section: null, root: null, nodes: [] };
  provideWorkspaceContext({
    id: "resume-window", active: true, head, trail, setTrail: () => {}, clearTrail: () => {}, status: null, setStatus: () => {}, openTab: () => {}, callSidebar: () => {},
  });
</script>

<main>{@render children()}</main>

<style>
  main {
    display: grid;
    height: 100dvh;
    padding: 0;
    overflow: hidden;
    background: var(--solid-panel);
  }
</style>
