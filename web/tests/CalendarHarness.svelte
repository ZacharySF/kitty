<!-- Browser fixture for tests/calendarColors and calendarQuickAdd: one active workspace tab around the real Calendar view and the app's page header. -->
<script>
  import Calendar from "/src/lib/Calendar.svelte";
  import PageHead from "/src/lib/PageHead.svelte";
  import { provideWorkspaceContext } from "/src/lib/workspaceContext.svelte.ts";

  const trail = $state({ section: null, root: null, nodes: [] });
  const head = $state({ tabs: null, list: null, menu: [], actions: null });
  provideWorkspaceContext({
    id: "harness",
    active: true,
    head,
    trail,
    setTrail(section, nodes, root) {
      trail.section = section;
      trail.nodes = nodes;
      trail.root = root ?? null;
    },
    clearTrail() {
      trail.section = null;
      trail.nodes = [];
      trail.root = null;
    },
    status: null,
    setStatus() {},
  });
</script>

<div class="view" data-kitty-panel="view">
  <PageHead view="calendar" place={null} title="Calendar" {trail} status={null} {head} onview={() => {}} />
  <Calendar demo />
</div>

<style>
  .view {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100vh;
  }
</style>
