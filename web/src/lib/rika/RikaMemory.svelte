<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import Icon from "../Icon.svelte";
  import { activeModules } from "../modules.svelte";
  import { usePageMenu } from "../workspaceContext.svelte";
  import { evidenceJobs, learningNote, type Learning, type LearningsState } from "./learnings";
  import type { MemoryState, Preference } from "./settings/settings";

  /**
   * What Rika remembers: what you told her about you (press a line to change it), then, with Job applications on, what
   * she learned from the jobs and resume edits you choose, which can be pinned to lead. Both can be forgotten. Searching
   * narrows these and looks through everything else she can see.
   */
  const SEARCH_MS = 250;
  const HITS = 8;
  /** Learned lines shown before "Show all". */
  const SHOWN = 8;
  let memory = $state<MemoryState | null>(null);
  let career = $state<LearningsState | null>(null);
  let query = $state("");
  let results = $state<MemoryState["results"]>([]);
  let searched = $state("");
  let error = $state("");
  let busy = $state("");
  let adding = $state("");
  let editing = $state<{ id: number; text: string } | null>(null);
  let all = $state(false);
  let timer = 0;
  let sequence = 0;
  const applyai = $derived(activeModules.enabled.includes("applyai"));

  const wanted = $derived(query.trim().toLowerCase());
  const fits = (text: string) => text.toLowerCase().includes(wanted);
  const preferences = $derived((memory?.preferences ?? []).filter((item) => fits(item.text)));
  const learned = $derived((career?.learnings ?? []).filter((item) => fits(`${item.text} ${learningNote(item)}`)));
  const shown = $derived(all || wanted ? learned : learned.slice(0, SHOWN));
  const sources = $derived(new Map((memory?.index.sources ?? []).map((source) => [source.source, source.label])));
  usePageMenu(() => [{ label: busy === "rebuild" ? "Reading again…" : "Read everything again", disabled: busy !== "", onselect: rebuild }]);

  async function load() {
    try {
      [memory, career] = await Promise.all([api<MemoryState>("/rika/memory"), applyai ? api<LearningsState>("/rika/learnings") : null]);
      error = "";
      // An index never built yet (a fresh workspace) is built once, so searching finds something.
      if (memory.index.sources.length && memory.index.sources.every((source) => !source.refreshed_at)) rebuild();
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  onMount(() => {
    void load();
    return () => window.clearTimeout(timer);
  });
  async function run(key: string, work: () => Promise<void>) {
    busy = key;
    try {
      await work();
      error = "";
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = "";
    }
  }
  function rebuild() {
    void run("rebuild", async () => {
      const { index } = await api<{ index: MemoryState["index"] }>("/rika/memory/rebuild", {});
      if (memory) memory = { ...memory, index };
    });
  }
  /** Each pause in typing asks the index once; a stale answer is dropped. */
  function search(value: string) {
    query = value;
    window.clearTimeout(timer);
    const text = value.trim();
    const ticket = ++sequence;
    if (!text) {
      results = [];
      searched = "";
      return;
    }
    timer = window.setTimeout(async () => {
      try {
        const found = await api<MemoryState>(`/rika/memory?q=${encodeURIComponent(text)}`);
        if (ticket !== sequence) return;
        // What you told her is above already, and her record of past edits names no thing of yours.
        results = found.results.filter((hit) => hit.source !== "oplog" && hit.source !== "preference");
        searched = text;
        error = "";
      } catch (cause) {
        if (ticket === sequence) error = (cause as Error).message;
      }
    }, SEARCH_MS);
  }

  function add(event: SubmitEvent) {
    event.preventDefault();
    const text = adding.trim();
    if (!text) return;
    void run("add", async () => {
      const { preference } = await api<{ preference: Preference }>("/rika/preferences", { text });
      if (memory) memory = { ...memory, preferences: [...memory.preferences, preference] };
      adding = "";
    });
  }
  function save(preference: Preference) {
    const text = editing?.id === preference.id ? editing.text.trim() : "";
    editing = null;
    if (!text || text === preference.text) return;
    void run(`save:${preference.id}`, async () => {
      const { preference: saved } = await api<{ preference: Preference }>(`/rika/preferences/${preference.id}`, { text });
      if (memory) memory = { ...memory, preferences: memory.preferences.map((item) => (item.id === saved.id ? saved : item)) };
    });
  }
  function forget(preference: Preference) {
    void run(`forget:${preference.id}`, async () => {
      const { deleted } = await api<{ deleted: number }>(`/rika/preferences/${preference.id}/delete`, {});
      if (memory) memory = { ...memory, preferences: memory.preferences.filter((item) => item.id !== deleted) };
    });
  }
  function learnedAction(item: Learning, action: "pin" | "forget") {
    void run(`${action}:${item.id}`, async () => {
      await api(`/rika/learnings/${item.id}/${action}`, action === "pin" ? { pinned: !item.pinned } : {});
      career = await api<LearningsState>("/rika/learnings");
    });
  }
  function start(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
</script>

<div class="page-bar">
  <label class="search-field"><Icon name="search" size={15} /><input type="search" aria-label="Search what Rika knows" placeholder="Search" value={query} oninput={(event) => search(event.currentTarget.value)} /></label>
</div>
<div class="page-scroll memory">
  {#if error}<p class="note" role="alert">{error} <button type="button" class="text-button" onclick={() => void load()}>Try again</button></p>{/if}
  {#if memory}
    {#if !wanted || preferences.length}
      <h2>About you</h2>
      <ul class="row-list" aria-label="About you">
        {#each preferences as preference (preference.id)}
          <li>
            {#if editing?.id === preference.id}
              <input class="edit" aria-label="What Rika remembers" bind:value={editing.text} {@attach start} onblur={() => save(preference)}
                onkeydown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); else if (event.key === "Escape") { event.preventDefault(); editing = null; } }} />
            {:else}
              <button type="button" class="text" title="Edit" onclick={() => (editing = { id: preference.id, text: preference.text })}>{preference.text}</button>
              <span class="acts"><button type="button" class="icon-button" aria-label={`Forget “${preference.text}”`} title="Forget" disabled={busy !== ""} onclick={() => forget(preference)}><Icon name="trash" size={15} /></button></span>
            {/if}
          </li>
        {/each}
        {#if !wanted}
          <li class="add">
            <form onsubmit={add}><Icon name="plus" size={15} /><input class="edit" aria-label="Tell Rika something to remember" placeholder="Something to remember" bind:value={adding} />
              {#if adding.trim()}<button type="submit" class="button" disabled={busy === "add"}>Add</button>{/if}</form>
          </li>
        {/if}
      </ul>
    {/if}
    {#if learned.length}
      <h2>From your job search</h2>
      <ul class="row-list" aria-label="From your job search">
        {#each shown as item (item.id)}
          <li title={career ? evidenceJobs(item, career.jobs).map((job) => job.label).join("\n") || undefined : undefined}>
            <span class="text">{item.text}</span>
            <small>{item.pinned ? "Pinned" : learningNote(item)}</small>
            <span class="acts">
              <button type="button" class="icon-button" aria-pressed={item.pinned} aria-label={`Pin “${item.text}”`} title={item.pinned ? "Unpin" : "Pin: it leads what Rika uses"} disabled={busy !== ""} onclick={() => learnedAction(item, "pin")}><Icon name="favorites" size={15} /></button>
              <button type="button" class="icon-button" aria-label={`Forget “${item.text}”`} title="Forget" disabled={busy !== ""} onclick={() => learnedAction(item, "forget")}><Icon name="trash" size={15} /></button>
            </span>
          </li>
        {/each}
        {#if shown.length < learned.length}<li class="more"><button type="button" class="text-button" onclick={() => (all = true)}>Show all {learned.length}</button></li>{/if}
      </ul>
    {/if}
    {#if wanted}
      {#if results.length}
        <h2>In your things</h2>
        <ul class="row-list" aria-label="In your things">
          {#each results.slice(0, HITS) as hit (`${hit.source}:${hit.ref}`)}
            <li>
              <svelte:element this={hit.view ? "a" : "span"} class="text hit" href={hit.view ? `#${hit.view}` : undefined}>
                <span>{hit.title}</span>{#if hit.snippet && hit.snippet !== hit.title}<small>{hit.snippet}</small>{/if}
              </svelte:element>
              <small>{sources.get(hit.source) ?? hit.source}</small>
            </li>
          {/each}
        </ul>
      {:else if searched.toLowerCase() === wanted && !preferences.length && !learned.length}<p class="note" role="status">Nothing matches “{query.trim()}”.</p>{/if}
    {/if}
  {/if}
</div>

<style>
  h2 {
    margin: 0;
    padding: 20px var(--page-x) 8px;
    border-bottom: 1px solid var(--hairline);
    color: var(--muted);
    font: 500 var(--fs-label) / 1.4 var(--font-ui);
    letter-spacing: 0;
  }
  li {
    font-size: var(--fs-control);
  }
  .text {
    flex: 1;
    min-width: 0;
    padding: 6px 0;
    background: none;
    color: var(--ink);
    text-align: left;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .hit {
    display: grid;
    gap: 2px;
  }
  .hit > * {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small,
  .note {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .note {
    margin: 0;
    padding: 20px var(--page-x);
  }
  .acts {
    display: flex;
    flex: none;
    gap: 2px;
    opacity: 0;
    transition: opacity var(--motion-ms, 140ms) ease;
  }
  li:is(:hover, :focus-within) .acts,
  li:has([aria-pressed="true"]) .acts {
    opacity: 1;
  }
  /* A line is changed, and a new one written, where it stands. */
  :global(:root body) .memory input.edit:not([class*="br-"]) {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
  }
  .add form {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 10px;
    color: var(--subtle);
  }
  .add:hover {
    background: none;
  }
  @media (hover: none) {
    .acts {
      opacity: 1;
    }
  }
  @media (max-width: 760px) {
    h2,
    .note {
      padding-inline: 14px;
    }
  }
</style>
