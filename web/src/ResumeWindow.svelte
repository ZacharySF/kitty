<script lang="ts">
  import { onMount } from "svelte";
  import EmptyState from "./lib/EmptyState.svelte";
  import { percent } from "./lib/modulePicker";
  import { moduleStore as store } from "./lib/modulePicker.svelte";
  import PageHead from "./lib/PageHead.svelte";
  import Resumes from "./lib/resume/Resumes.svelte";
  import { provideWorkspaceContext, type PageHeadParts, type WorkspaceTrail } from "./lib/workspaceContext.svelte";

  /** The resumes in a window of their own (docs/resume-module-design.md): the app's header over the one page, and nothing else of rika!. */
  const head = $state<PageHeadParts>({ tabs: null, menu: [], actions: null });
  const trail: WorkspaceTrail = { section: null, root: null, nodes: [] };
  const place = { id: "resumes", label: "Resumes", icon: "resumes", tabs: [{ view: "workshop" as const, label: "Resumes" }], more: [], inside: [] };
  provideWorkspaceContext({
    id: "resume-window", active: true, head, trail, setTrail: () => {}, clearTrail: () => {}, status: null, setStatus: () => {}, openTab: () => {},
  });
  onMount(() => void store.load());
  const download = async () => (await store.fetch("typst")) && store.restart();
</script>

<svelte:head><title>Resumes</title></svelte:head>
<main>
  <PageHead view="workshop" {place} title="Resumes" {trail} status={null} {head} onview={() => {}} />
  <div class="page-body">
    {#if store.modules?.missing.includes("typst")}
      <!-- rika! offers this in its Settings, which this window does not have. -->
      <div class="missing">
        <EmptyState title="Typst isn't installed">
          <p>It draws the pages.</p>
          {#snippet actions()}<button type="button" class="button primary" disabled={store.busy || store.restarting} onclick={download}>{store.restarting ? "Opening again…" : store.progress ? `${percent(store.progress)}%` : "Download"}</button>{/snippet}
        </EmptyState>
        {#if store.packsError}<p role="alert">{store.packsError}</p>{/if}
      </div>
    {:else}<Resumes alone />{/if}
  </div>
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    padding: 0;
    background: var(--solid-panel);
  }
  .page-body {
    display: grid;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .missing {
    align-self: center;
    text-align: center;
  }
  [role="alert"] {
    margin: 0 auto;
  }
</style>
