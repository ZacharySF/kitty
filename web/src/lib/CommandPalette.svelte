<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import { api } from "./api";
  import type { CramCourse } from "./cram/courses";
  import { hitIcon, hitLabel, hitTarget, markName, nameRank, oneLine, paletteGroups, plain, searchPath, type Row, type SearchHit, type SearchResult, type Segment } from "./searchHits";
  import { searchPages } from "./places";
  import { viewEnabled, type AnyView } from "./workspace";
  import { activeModules } from "./modules.svelte";
  import { morningBrief } from "./goals/brief.svelte";
  import { launchMath, type MathLaunch } from "./math/launch";
  import { voiceEnabled } from "./rika/rika";
  import { rika } from "./rika/session.svelte";

  /**
   * Ctrl K: one field and, once you type, one list: pages, your things and the few actions that have no button in sight.
   * Pages, actions, mind maps and Cram's courses match by name; your other things (notes, documents, tags, classes,
   * calendar, flashcards and jobs) come from the full-text index. Escape or a click outside closes.
   */
  let { enabled, onclose, onview, onopenjob, onadd, onhelp, onreload, onnewcard, onterminal, ontheme }: {
    enabled: readonly string[];
    onclose: () => void;
    onview: (view: AnyView) => void;
    onopenjob: (id: number) => void;
    /** Adds a posting; absent when Job applications is off. */
    onadd?: () => void;
    onhelp: () => void;
    /** Reads config.toml again. */
    onreload: () => void;
    /** Opens the quick-add flashcard popover; absent when Flashcards is off. */
    onnewcard?: () => void;
    /** Opens a terminal in a Tern window; absent when the Terminal module is off. */
    onterminal?: () => void;
    /** Opens the theme carousel. */
    ontheme: () => void;
  } = $props();

  const LIMIT = 8;
  let dialog: HTMLDialogElement;
  let field = $state<HTMLInputElement>();
  let query = $state("");
  let found = $state<SearchHit[]>([]);
  let selected = $state(0);
  let error = $state("");
  const text = $derived(query.trim().toLowerCase());

  const mapsOn = $derived(viewEnabled("schema", enabled));
  let maps = $state<{ id: number; title: string }[]>([]);
  let courses = $state<CramCourse[]>([]);
  function openMap(id: number | "new" = "new") { location.hash = `#schema/${id}`; }
  const mathOn = $derived(viewEnabled("math", enabled));
  function openMath(kind: MathLaunch) {
    launchMath(kind);
    onview("math");
  }
  type Action = { label: string; meta?: string; icon: string; run: () => void };
  const actions = $derived<Action[]>([
    ...(onadd ? [{ label: "Add job", icon: "jobs", run: onadd }] : []),
    ...(onnewcard ? [{ label: "New card", icon: "flashcards", run: onnewcard }] : []),
    ...(mapsOn ? [{ label: "New mind map", icon: "schema", run: () => openMap() }] : []),
    ...(mathOn ? [
      { label: "Mental math sprint", icon: "math", run: () => openMath("sprint") },
      { label: "Next math lesson", icon: "math", run: () => openMath("lesson") },
    ] : []),
    ...(voiceEnabled(activeModules) ? [{ label: "Brain dump", icon: "voice", run: () => void rika.listen("dump") }] : []),
    // Rika's brief in her conversation, swept first when today has none yet.
    { label: "Morning brief", icon: "goals", run: () => void morningBrief.show() },
    ...(onterminal ? [{ label: "Open terminal", icon: "terminal", run: onterminal }] : []),
    { label: "Change theme", meta: "Ctrl Y", icon: "look", run: ontheme },
    { label: "Keyboard shortcuts", meta: "?", icon: "questions", run: onhelp },
    { label: "Reload config.toml", icon: "sync", run: onreload },
  ]);
  const named = (group: Row["group"], label: string, rest: Pick<Row, "meta" | "icon" | "run">): Row => ({ group, label, rank: nameRank(label, text), marks: markName(label, text), ...rest });
  const groups = $derived(!text ? [] : paletteGroups([
    ...searchPages(enabled, activeModules.views).map((page) => named("Pages", page.label, { meta: page.place === page.label ? "" : page.place, icon: page.icon, run: () => onview(page.id) })),
    ...actions.map((action) => named("Actions", action.label, { meta: action.meta ?? "", icon: action.icon, run: action.run })),
    ...maps.map((map) => named("Your things", map.title, { meta: "Mind map", icon: "schema", run: () => openMap(map.id) })),
    ...courses.map((course) => named("Your things", course.title, { meta: "Course", icon: "study", run: () => { location.hash = `#study/c/${encodeURIComponent(course.id)}`; } })),
    ...found.map((hit): Row => ({
      group: "Your things", label: plain(hit.title_marks) || hit.title || "Untitled", meta: hitLabel(hit), icon: hitIcon(hit),
      marks: hit.title_marks.length ? hit.title_marks : [[hit.title || "Untitled", false]], run: () => open(hit),
      // What it says there is worth a line only when its title does not hold the words.
      snippet: hit.title_marks.some(([, hitIt]) => hitIt) ? [] : oneLine(hit.snippet),
    })),
  ], LIMIT));
  const rows = $derived(groups.flatMap((group) => group.rows));
  function open(hit: SearchHit) {
    const target = hitTarget(hit);
    if ("job" in target) onopenjob(target.job);
    // Asked for again, the open one still comes to the front (a phone may show the list over it).
    else if ("hash" in target) { if (location.hash === target.hash) window.dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = target.hash; }
    else {
      if (target.storage) try { sessionStorage.setItem(...target.storage); } catch { /* The view still opens. */ }
      onview(target.view);
    }
  }

  onMount(() => {
    dialog.showModal();
    field?.focus();
  });
  // Ctrl K can open before the modules are read; maps and courses load once their module is known to be on.
  let requested = false;
  $effect(() => {
    if (!mapsOn || requested) return;
    requested = true;
    void api<{ maps: { id: number; title: string }[] }>("/schema").then((result) => { maps = result.maps; }).catch(() => { /* Maps stay reachable through Notes. */ });
    void api<{ courses: CramCourse[] }>("/cram/courses").then((result) => { courses = result.courses; }).catch(() => { /* Courses stay reachable through Study. */ });
  });
  $effect(() => {
    const wanted = query.trim();
    selected = 0;
    error = "";
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!wanted) {
        found = [];
        return;
      }
      void api<SearchResult>(searchPath(wanted, LIMIT))
        .then((result) => { if (!cancelled) found = result.hits; })
        .catch((cause) => { if (!cancelled) error = (cause as Error).message; });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
  function run(row: Row | undefined) {
    if (!row) return;
    onclose();
    row.run();
  }
  function key(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (rows.length) selected = (selected + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(rows[selected]);
    }
  }
</script>

{#snippet marked(parts: Segment[])}{#each parts as [part, hit], index (index)}{#if hit}<mark>{part}</mark>{:else}{part}{/if}{/each}{/snippet}

<dialog bind:this={dialog} class="search" class:open={text} aria-label="Search rika!" oncancel={onclose} onkeydown={key} onclick={(event) => { if (event.target === dialog) onclose(); }}>
  <div class="field">
    <Icon name="search" size={18} />
    <input bind:this={field} bind:value={query} class="query" type="text" role="combobox" aria-expanded={rows.length > 0} aria-controls="search-results" aria-activedescendant={rows.length ? `search-${selected}` : undefined}
      aria-label="Search pages, your things and actions" placeholder="Search" autocomplete="off" spellcheck="false" />
  </div>
  {#if text}
    <div class="results" id="search-results" role="listbox" aria-label="Results">
      {#each groups as group (group.label)}
        <div role="group" aria-label={group.label}>
          <span class="label" aria-hidden="true">{group.label}</span>
          {#each group.rows as row, at (`${row.meta}:${row.label}:${at}`)}
            {@const index = rows.indexOf(row)}
            <!-- svelte-ignore a11y_click_events_have_key_events (keys are handled on the dialog) -->
            <div id={`search-${index}`} role="option" class="choice" tabindex="-1" aria-selected={selected === index} onpointermove={() => (selected = index)} onclick={() => run(row)}>
              <Icon name={row.icon} size={16} />
              <span class="name"><span>{@render marked(row.marks)}</span>{#if row.snippet?.length}<small>{@render marked(row.snippet)}</small>{/if}</span>
              {#if row.meta}<span class="meta">{row.meta}</span>{/if}
            </div>
          {/each}
        </div>
      {:else}<p>No results</p>{/each}
      {#if error}<p role="alert">{error}</p>{/if}
    </div>
  {/if}
</dialog>

<style>
  :global(:root body) dialog.search {
    width: min(600px, calc(100vw - 24px));
    max-height: min(640px, calc(100dvh - 14vh - 24px));
    margin: 14vh auto auto;
    padding: 0;
    overflow: hidden;
  }
  .search[open] {
    display: flex;
    flex-direction: column;
  }
  .field {
    display: flex;
    align-items: center;
    flex: none;
    gap: 12px;
    padding: 0 18px;
    color: var(--muted);
  }
  .open .field {
    border-bottom: 1px solid var(--hairline);
  }
  :global(:root:root body) .field input.query {
    flex: 1;
    min-width: 0;
    height: 54px;
    padding: 0;
    border: 0;
    background: none;
    outline: none;
    font-size: 17px;
  }
  /* A listbox inside a dialog is not an overlay of its own. */
  :global(:root body) .search .results {
    min-height: 0;
    padding: 6px;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    overflow-y: auto;
  }
  .label {
    display: block;
    padding: 9px 12px 4px;
    color: var(--subtle);
    font-size: var(--fs-label);
  }
  [role="option"] {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 38px;
    padding: 5px 12px;
    border-radius: var(--r-item);
    font-size: var(--fs-control);
    cursor: pointer;
  }
  [role="option"][aria-selected="true"] {
    background: var(--wash);
  }
  [role="option"] > :global(svg) {
    color: var(--muted);
  }
  .name {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .name > * {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small,
  .meta {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .meta {
    flex: none;
  }
  mark {
    background: none;
    color: inherit;
    font-weight: 650;
  }
  p {
    margin: 0;
    padding: 12px;
    color: var(--muted);
    font-size: var(--fs-control);
  }
</style>
