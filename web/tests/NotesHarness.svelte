<!-- Browser fixture for tests/notes.browser.test.mjs: one active workspace tab around the real Notes place. It holds the
     address as App.svelte does: a #<kind>/<id> link opens there, and what shows is reported back. -->
<script>
  import NotesPlace from "/src/lib/notes/NotesPlace.svelte";
  import PageHead from "/src/lib/PageHead.svelte";
  import { noteLink } from "/src/lib/workspace.ts";
  import { provideWorkspaceContext } from "/src/lib/workspaceContext.svelte.ts";

  const trail = $state({ section: null, root: null, nodes: [] });
  const head = $state({ tabs: null, list: null, menu: [], actions: null });
  let at = $state(noteLink(location.hash.slice(1)) ?? { view: "notes", id: null });
  provideWorkspaceContext({
    id: "harness", active: true, head, trail, status: null,
    setTrail: () => {}, clearTrail: () => {},
    setStatus(status) { window.notesHarness.status = status; },
    openTab(link) { window.notesHarness.newTabs = [...(window.notesHarness.newTabs ?? []), link]; },
    callSidebar() {},
  });
  function shows(view, id, title) {
    at = { view, id };
    window.notesHarness.shown = { view, id, title };
    history.replaceState(null, "", id === null ? `#${view}` : `#${view}/${id}`);
  }
</script>

<svelte:window onhashchange={() => { const link = noteLink(location.hash.slice(1)); if (link) at = link; }} />
<!-- The view panel App.svelte puts around a view, with the header WorkspacePane.svelte draws; panel fullscreen (Ctrl+F) acts on it. -->
<div class="view" data-kitty-panel="view" tabindex="-1">
  <PageHead view="notes" place={null} title="Notes" {trail} status={null} {head} onview={() => {}} />
  <div class="page-body"><NotesPlace demo view={at.view} open={at.id} onitem={shows} /></div>
</div>

<style>
  .view { display: flex; flex-direction: column; height: 100dvh; }
  .page-body { display: grid; flex: 1; min-height: 0; overflow: hidden; }
  .page-body > :global([data-fills-window]) { min-width: 0; min-height: 0; }
</style>
