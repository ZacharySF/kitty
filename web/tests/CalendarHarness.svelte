<!-- Browser fixture for tests/calendarColors: one active workspace tab around the real Calendar view. -->
<script>
  import Calendar from "/src/lib/Calendar.svelte";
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
  <Calendar demo />
</div>

<style>
  .view {
    display: grid;
    height: 100vh;
  }
</style>
