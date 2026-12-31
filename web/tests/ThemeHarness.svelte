<!-- Browser fixture for tests/themes.browser.test.mjs: the app's own sidebar, out as it is over a page, and page header round one page of shared controls, every sample synthetic. -->
<script>
  import EmptyState from "/src/lib/EmptyState.svelte";
  import Loader from "/src/lib/Loader.svelte";
  import PageHead from "/src/lib/PageHead.svelte";
  import Sidebar from "/src/lib/Sidebar.svelte";
  import ThemeLayer from "/src/lib/themes/ThemeLayer.svelte";
  import Select from "/src/lib/ui/Select.svelte";

  /** The open page, forwarded to ThemeLayer (stage.svelte.ts): "today" is Home, as the app's own router would set it. */
  let { page: openPage = "today" } = $props();
  let range = $state("week");
  let done = $state(true);
  // `?long`: a long scrolling list of rows, for the performance budget (themes.browser.test.mjs).
  const long = new URLSearchParams(location.search).has("long");
  const ROWS = Array.from({ length: 400 }, (_, index) => index);
  const place = (id, label, icon) => ({ id, label, icon, tabs: [{ view: id, label }], more: [] });
  const study = place("study", "Study", "study");
  const sections = [{ label: "", places: [study] }, { label: "Career", places: [place("jobs", "Jobs", "jobs")] }];
  const head = { list: null, tabs: { label: "Study pages", items: [{ id: "tasks", label: "Tasks" }, { id: "history", label: "History" }], current: "tasks", select() {} }, menu: [], actions: null };
  const none = () => {};
</script>

<ThemeLayer view={openPage} />
<div class="harness" id="specimen">
  <Sidebar {sections} current="study" list="none" held marks={{}} onplace={none}>
    {#snippet find()}{/snippet}
    {#snippet next()}{/snippet}
  </Sidebar>
  <main class="pane" data-surface-sample>
    <PageHead view="study" place={study} title="Study" trail={{ section: null, nodes: [], root: null }} status={null} {head} onview={none} />
    <div class="body">
      <div class="column">
        <p data-sample="body">Re-read the hazard chapter before Thursday.</p>
        <p class="muted" data-sample="muted">Next review at 18:00</p>
        <small class="dim" data-sample="dim">Updated 4 min ago</small>
        <p class="error" data-sample="error">Overdue</p>
        <ul class="tasks">
          <li><span class="dot" style:background="var(--c2)"></span><label><input type="checkbox" bind:checked={done} data-tick /> Draw SN1 vs SN2 comparison</label></li>
          <li><span class="dot" style:background="var(--c3)"></span><label><input type="checkbox" /> Finish eigenvalue problem set</label></li>
        </ul>
        <div class="row">
          <Select label="Range" options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }]} bind:value={range} />
          <button type="button" class="button" aria-pressed="true" data-sample="pressed toggle">Focus</button>
          <button type="button" class="button primary" data-sample="primary">Start focus</button>
          <button type="button" class="button" data-focus-target>Study ahead</button>
        </div>
        <div role="listbox" aria-label="Decks" class="listbox">
          <div role="option" aria-selected="true" tabindex="-1" data-sample="selected option">Eigen everything</div>
          <div role="option" aria-selected="false" tabindex="-1">Reaction mechanisms</div>
        </div>
      </div>
      <div class="column">
        <EmptyState level={3} title="Nothing due" />
        <Loader kind="view" label="Waking the brain…" />
      </div>
    </div>
    {#if long}
      <div class="long-list" data-long-list>
        {#each ROWS as row (row)}
          <div class="long-row"><span class="dot" style:background={`var(--c${(row % 6) + 1})`}></span> Review card {row + 1} <span class="muted">due in {row % 9} days</span></div>
        {/each}
      </div>
    {/if}
  </main>
</div>

<style>
  .harness {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    height: 100dvh;
    padding: var(--shell-inset, var(--gap));
  }
  main { grid-area: 1 / 1; min-height: 0; margin-left: 244px; overflow: auto; }
  .body { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 16px; padding: 16px; }
  .column { display: grid; align-content: start; gap: 10px; }
  .muted { color: var(--muted); }
  .dim { color: var(--subtle); }
  .error { color: var(--error); }
  p { margin: 0; }
  .tasks { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
  .tasks li { display: flex; align-items: center; gap: 8px; }
  .dot { width: 6px; height: 6px; border-radius: 2px; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  [role="option"] { padding: 5px 10px; }
  .listbox { display: grid; gap: 2px; }
  .long-list { height: 320px; overflow: auto; }
  .long-row { display: flex; align-items: center; gap: 8px; padding: 6px 16px; border-bottom: 1px solid var(--hairline); }
</style>
