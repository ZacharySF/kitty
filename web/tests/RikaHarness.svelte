<!-- Browser fixture for tests/rika.browser.test.mjs: Rika's dock and toasts over a page, or (`page`) her own page under the app's header. -->
<script lang="ts">
  import PageHead from "../src/lib/PageHead.svelte";
  import Rika from "../src/lib/rika/Rika.svelte";
  import RikaPage from "../src/lib/rika/RikaPage.svelte";
  import { provideWorkspaceContext, type PageHeadParts, type WorkspaceTrail } from "../src/lib/workspaceContext.svelte";

  let { page, opened }: { page: boolean; opened: (view: string) => void } = $props();
  const trail = $state<WorkspaceTrail>({ section: null, root: null, nodes: [] });
  const head = $state<PageHeadParts>({ tabs: null, list: null, menu: [], actions: null });
  provideWorkspaceContext({
    id: "harness", active: true, head, trail, status: null,
    setTrail: (section, nodes, root) => Object.assign(trail, { section, nodes, root: root ?? null }),
    clearTrail: () => Object.assign(trail, { section: null, nodes: [], root: null }),
    setStatus: () => {}, openTab: () => {}, callSidebar: () => {},
  });
</script>

<div class="shell">
  <main id="main-content" tabindex="-1" class="pane">
    {#if page}
      <PageHead view="rika" place={null} title="Rika" {trail} status={null} {head} onview={opened} />
      <div class="page-body"><RikaPage onview={opened} /></div>
    {:else}<h1>Page</h1>{/if}
  </main>
  <Rika onpage={page} onnavigate={opened} />
</div>

<style>
  .shell { display: grid; grid-auto-flow: column; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 8px; height: 100dvh; padding: 8px; }
  main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .page-body { display: flex; flex: 1; flex-direction: column; min-height: 0; }
  .page-body > :global([data-fills-window]) { flex: 1; min-height: 0; }
</style>
