<script lang="ts">
  import type { Snippet } from "svelte";
  import PageHead from "../PageHead.svelte";
  import { provideWorkspaceContext, type PageHeadParts, type WorkspaceTrail } from "../workspaceContext.svelte";

  /** The app's header over the resumes and nothing else of rika!: for a window of their own, and for the editor that runs without it. */
  let { children }: { children: Snippet } = $props();
  const head = $state<PageHeadParts>({ tabs: null, list: null, menu: [], actions: null });
  const trail: WorkspaceTrail = { section: null, root: null, nodes: [] };
  const place = { id: "resumes", label: "Resumes", icon: "resumes", tabs: [{ view: "workshop" as const, label: "Resumes" }], more: [], inside: [] };
  provideWorkspaceContext({
    id: "resume-window", active: true, head, trail, setTrail: () => {}, clearTrail: () => {}, status: null, setStatus: () => {}, openTab: () => {}, callSidebar: () => {},
  });
</script>

<main>
  <PageHead view="workshop" {place} title="Resumes" {trail} status={null} {head} onview={() => {}} />
  <div>{@render children()}</div>
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    padding: 0;
    background: var(--solid-panel);
  }
  div {
    display: grid;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
</style>
