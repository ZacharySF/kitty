<!-- Browser fixture for tests/rikaSettings.browser.test.mjs: one active workspace tab around the real Settings view, plus the real Rika UI. -->
<script lang="ts">
  import WorkspaceSettings from "../src/lib/WorkspaceSettings.svelte";
  import Rika from "../src/lib/rika/Rika.svelte";
  import { provideWorkspaceContext, type PageHeadParts, type WorkspaceTrail } from "../src/lib/workspaceContext.svelte";

  let { opened }: { opened: (view: string) => void } = $props();
  const trail: WorkspaceTrail = { section: null, root: null, nodes: [] };
  const head = $state<PageHeadParts>({ tabs: null, list: null, menu: [], actions: null });
  provideWorkspaceContext({
    head,
    id: "harness",
    active: true,
    trail,
    setTrail: () => {},
    clearTrail: () => {},
    status: null,
    setStatus: () => {},
    openTab: () => {}, callSidebar: () => {},
  });
</script>

<main id="view"><WorkspaceSettings demo={true} onchange={async () => {}} /></main>
<Rika onnavigate={opened} />
