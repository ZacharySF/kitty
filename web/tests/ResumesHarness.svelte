<!-- Browser fixture for tests/resumes.browser.test.mjs: one tab with the header the app draws and the real Resumes page. -->
<script lang="ts">
  import PageHead from "../src/lib/PageHead.svelte";
  import Resumes from "../src/lib/resume/Resumes.svelte";
  import { provideWorkspaceContext, type PageHeadParts, type WorkspaceTrail } from "../src/lib/workspaceContext.svelte";

  const head = $state<PageHeadParts>({ tabs: null, list: null, menu: [], actions: null });
  const trail: WorkspaceTrail = { section: null, root: null, nodes: [] };
  const place = { id: "resumes", label: "Resumes", icon: "resumes", tabs: [{ view: "workshop" as const, label: "Resumes" }], more: [], inside: [] };
  provideWorkspaceContext({
    id: "resumes-harness", active: true, head, trail, setTrail: () => {}, clearTrail: () => {}, status: null, setStatus: () => {}, openTab: () => {}, callSidebar: () => {},
  });
</script>

<PageHead view="workshop" {place} title="Resumes" {trail} status={null} {head} onview={() => {}} />
<div class="page-body"><Resumes /></div>

<style>
  .page-body {
    display: grid;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
</style>
