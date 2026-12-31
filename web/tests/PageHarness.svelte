<!-- For harnesses that mount one page: the workspace context a page needs, and the header its tabs, controls and menu
     go to (the real PageHead). A page is `component` with `props`, or the children. -->
<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import PageHead from "../src/lib/PageHead.svelte";
  import type { AnyView } from "../src/lib/workspace";
  import { provideWorkspaceContext, type PageHeadParts, type SaveStatus, type WorkspaceTrail } from "../src/lib/workspaceContext.svelte";

  let { view, title, component: Page, props = {}, children }: {
    view: AnyView; title: string; component?: Component<Record<string, unknown>>; props?: Record<string, unknown>; children?: Snippet;
  } = $props();
  const head = $state<PageHeadParts>({ tabs: null, list: null, menu: [], actions: null });
  const trail = $state<WorkspaceTrail>({ section: null, root: null, nodes: [] });
  let status = $state<SaveStatus | null>(null);
  provideWorkspaceContext({
    id: "harness", active: true, head, trail,
    setTrail: (section, nodes, root) => Object.assign(trail, { section, nodes, root: root ?? null }),
    clearTrail: () => Object.assign(trail, { section: null, nodes: [], root: null }),
    get status() { return status; },
    setStatus: (next) => (status = next),
    openTab: () => {}, callSidebar: () => {},
  });
</script>

<div class="page">
  <PageHead {view} place={null} {title} {trail} {status} {head} onview={() => {}} />
  <div class="body">{#if Page}<Page {...props} />{:else}{@render children?.()}{/if}</div>
</div>

<style>
  .page {
    display: flex;
    flex: 1;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }
  .body {
    position: relative;
    display: grid;
    flex: 1;
    min-height: 0;
  }
</style>
