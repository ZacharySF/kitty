<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import { api } from "./api";
  import { hitIcon, hitLabel, hitTarget, oneLine, plain, searchPath, type SearchHit, type SearchResult, type Segment } from "./searchHits";
  import { groupOf, visibleNavigation, type AnyView } from "./workspace";
  import { activeModules } from "./modules.svelte";
  import { buildStore } from "./build.svelte";
  import { morningBrief } from "./goals/brief.svelte";
  import { launchMath, type MathLaunch } from "./math/launch";
  import { rika } from "./rika/session.svelte";
  import { homeBoard, homeEditor, templatePicker } from "./home/templatePicker.svelte";
  import { MAX_MODES, resolveModes } from "./home/modes";
  import { modeUi, useMode } from "./home/modes.svelte";

  /**
   * Spotlight-style palette (Ctrl K): one large field, nothing else until you type,
   * then up to six results with the top hit emphasised. Sections and commands match by
   * name; records (notes, documents, quick notes, tags, study, calendar, flashcards and,
   * with ApplyAI, jobs) come from the full-text index with the matched words marked.
   * Esc or a click outside closes.
   */
  let {
    enabled,
    onclose,
    onview,
    onopenjob,
    onadd,
    onhelp,
    onedit,
    onnewcard,
    onreload,
    onterminal,
    onrika,
    onsettings,
    onnotifications,
  }: {
    enabled: readonly string[];
    onclose: () => void;
    onview: (view: AnyView) => void;
    onopenjob: (id: number) => void;
    onadd: () => void;
    onhelp: () => void;
    /** Page edit mode on the page in view (home: its own edit mode). */
    onedit: () => void;
    /** Opens the quick-add flashcard popover; absent when Flashcards is off. */
    onnewcard?: () => void;
    onreload: () => void;
    /** Opens a terminal in a Tern window; absent when the Terminal module is off. */
    onterminal?: () => void;
    /** Opens Rika's history drawer. */
    onrika: () => void;
    /** Opens Settings on a page (`appearance`, `modules`, …). */
    onsettings: (page: string) => void;
    /** Opens the notification centre; absent when no module sends reminders. */
    onnotifications?: () => void;
  } = $props();

  const LIMIT = 6;
  let dialog: HTMLDialogElement;
  let searchField = $state<HTMLInputElement>();
  let query = $state("");
  let found = $state<SearchHit[]>([]);
  let selected = $state(0);
  let error = $state("");
  const applyai = $derived(enabled.includes("applyai"));
  const typed = $derived(query.trim().length > 0);

  type Choice = { label: string; meta: string; icon: string; run: () => void; marks?: Segment[]; snippet?: Segment[] };
  // Q19: Ctrl K opens the one mind-map editor on a map, or on a new one.
  const mapsOn = $derived(visibleNavigation(enabled).some((item) => item.id === "schema"));
  let mapList = $state<{ id: number; title: string }[]>([]);
  /** Switching view always mounts the editor afresh; it picks the request up from the session. */
  function openMap(id?: number) {
    try { sessionStorage.setItem(id ? "kitty.schema.open-map" : "kitty.schema.new-map", id ? String(id) : "1"); } catch { /* Opens the last map. */ }
    onview("schema");
  }
  const mathOn = $derived(visibleNavigation(enabled).some((item) => item.id === "math"));
  function openMath(kind: MathLaunch) {
    launchMath(kind);
    onview("math");
  }
  const modes = $derived(resolveModes(buildStore.build.ui.modes));
  const actions = $derived<Choice[]>([
    ...(applyai ? [{ label: "Add job", meta: "Action", icon: "jobs", run: () => onadd() }] : []),
    ...(onnewcard ? [{ label: "New card", meta: "Flashcards", icon: "flashcards", run: () => onnewcard() }] : []),
    ...(mapsOn ? [{ label: "New mind map", meta: "Action", icon: "schema", run: () => openMap() }] : []),
    ...(onterminal ? [{ label: "Open terminal", meta: "Tern window", icon: "terminal", run: () => onterminal() }] : []),
    { label: "Rika history", meta: "Rika", icon: "kitty", run: () => onrika() },
    { label: "Brain dump", meta: "Rika · talk, then one plan", icon: "kitty", run: () => void rika.listen("dump") },
    // Q15 A: opens Rika's brief, sweeping first when today has none yet.
    { label: "Morning brief", meta: "Rika", icon: "goals", run: () => void morningBrief.show() },
    ...(mathOn ? [
      { label: "Mental math sprint", meta: "Math", icon: "math", run: () => openMath("sprint") },
      { label: "Next math lesson", meta: "Math", icon: "math", run: () => openMath("lesson") },
    ] : []),
    // The top bar carries no theme or bell: both live here (and in the tab menu).
    { label: "Theme", meta: "Settings · Appearance", icon: "settings", run: () => onsettings("appearance") },
    // Rika offers one template once; the whole library stays here.
    // Already home: going there again would redraw it and lose the control to hand focus back to.
    { label: "Home templates", meta: "Home · pick a layout by group", icon: "today", run: () => { templatePicker.open = true; if (location.hash !== "#today") onview("today"); } },
    { label: "Edit home", meta: "Home · move, add or remove widgets", icon: "today", run: () => { homeEditor.on = true; onview("today"); } },
    { label: "Home widgets", meta: "Home · bring in or hide a chat start's widgets (Alt + W)", icon: "today", run: () => { homeBoard.shown = !homeBoard.shown; if (location.hash !== "#today") onview("today"); } },
    // Modes (home/modes.ts): every other mode by name, and a new one from a template.
    ...modes.list.filter((mode) => mode.id !== modes.current).map((mode) => ({ label: `Switch to ${mode.name} mode`, meta: "Mode", icon: "today", run: () => void useMode(mode.id) })),
    ...(modes.list.length < MAX_MODES ? [{ label: "Add mode", meta: "Mode · a home from a template", icon: "today", run: () => { modeUi.dialog = { kind: "add" }; } }] : []),
    { label: "Edit this page", meta: "Action", icon: "settings", run: () => onedit() },
    ...(onnotifications ? [{ label: "Notifications", meta: "Action", icon: "today", run: () => onnotifications() }] : []),
    { label: "Keyboard shortcuts", meta: "Action", icon: "questions", run: () => onhelp() },
    { label: "Reload configuration", meta: "Action", icon: "refresh", run: () => onreload() },
    { label: "Edit build", meta: "Action", icon: "settings", run: () => { buildStore.editorOpen = true; } },
  ]);
  /** Prefix matches rank above substring matches, so "cal" puts Calendar first. */
  const choices = $derived.by<Choice[]>(() => {
    const text = query.trim().toLowerCase();
    if (!text) return [];
    const local: Choice[] = [
      ...visibleNavigation(enabled, activeModules.views).map((item) => ({
        label: item.label,
        meta: groupOf(item.id, activeModules.views)?.label || "Section",
        icon: item.icon,
        run: () => onview(item.id),
      })),
      ...actions,
      ...mapList.map((map) => ({ label: map.title, meta: "Mind map", icon: "schema", run: () => openMap(map.id) })),
    ];
    const rank = (label: string) => {
      const name = label.toLowerCase();
      return name.startsWith(text) ? 0 : name.split(/\s+/).some((word) => word.startsWith(text)) ? 1 : name.includes(text) ? 2 : -1;
    };
    const matched = local
      .map((choice) => ({ choice, score: rank(choice.label) }))
      .filter(({ score }) => score >= 0)
      .sort((a, b) => a.score - b.score)
      .map(({ choice }) => choice);
    const records = found.map((hit) => ({
      label: plain(hit.title_marks) || hit.title || "Untitled",
      meta: hit.kind === "job" ? `Job #${hit.id}` : hitLabel(hit),
      icon: hitIcon(hit),
      marks: hit.title_marks,
      snippet: oneLine(hit.snippet),
      run: () => open(hit),
    }));
    return [...matched, ...records].slice(0, LIMIT);
  });
  function open(hit: SearchHit) {
    const target = hitTarget(hit);
    if ("job" in target) onopenjob(target.job);
    else if ("hash" in target) location.hash = target.hash;
    else {
      if (target.storage) try { sessionStorage.setItem(...target.storage); } catch { /* The view still opens. */ }
      onview(target.view);
    }
  }

  onMount(() => {
    dialog.showModal();
    searchField?.focus();
  });
  // Ctrl K can open before the modules are read; the maps load once Mind maps is known to be on.
  let mapsRequested = false;
  $effect(() => {
    if (!mapsOn || mapsRequested) return;
    mapsRequested = true;
    void api<{ maps: { id: number; title: string }[] }>("/schema").then((result) => { mapList = result.maps; }).catch(() => { /* Maps stay reachable through Mind maps. */ });
  });
  $effect(() => {
    const text = query.trim();
    selected = 0;
    error = "";
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!text) {
        found = [];
        return;
      }
      void api<SearchResult>(searchPath(text, LIMIT))
        .then((result) => {
          if (!cancelled) found = result.hits;
        })
        .catch((cause) => {
          if (!cancelled) error = cause.message;
        });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
  function run(index: number) {
    const choice = choices[index];
    if (!choice) return;
    onclose();
    choice.run();
  }
  function key(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      selected = Math.max(0, Math.min(choices.length - 1, selected + (event.key === "ArrowDown" ? 1 : -1)));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(selected);
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="spotlight"
  class:open={typed}
  aria-label="Search rika!"
  oncancel={onclose}
  onkeydown={key}
  onclick={(event) => {
    if (event.target === dialog) onclose();
  }}
>
  <div class="field">
    <Icon name="search" size={20} />
    <input
      bind:this={searchField}
      bind:value={query}
      class="query"
      type="text"
      role="combobox"
      aria-expanded={typed && choices.length > 0}
      aria-controls="spotlight-results"
      aria-activedescendant={choices.length ? `spotlight-${selected}` : undefined}
      aria-label="Search sections, commands, notes and records"
      placeholder="rika! search"
      autocomplete="off"
      spellcheck="false"
    />
  </div>
  {#if typed}
    <div class="results" id="spotlight-results" role="listbox" aria-label="Results">
      {#each choices as choice, index (`${choice.meta}:${choice.label}:${index}`)}
        <!-- svelte-ignore a11y_click_events_have_key_events (keys are handled on the dialog) -->
        <div
          id={`spotlight-${index}`}
          role="option"
          tabindex="-1"
          aria-selected={selected === index}
          data-top={index === 0}
          onpointermove={() => (selected = index)}
          onclick={() => run(index)}
        >
          <span class="icon"><Icon name={choice.icon} size={index === 0 ? 18 : 15} /></span>
          <span class="label">
            {#if choice.marks}{#each choice.marks as [text, hit], part (part)}{#if hit}<mark>{text}</mark>{:else}{text}{/if}{/each}{:else}{choice.label}{/if}
            {#if choice.snippet?.length}<small class="snippet">{#each choice.snippet as [text, hit], part (part)}{#if hit}<mark>{text}</mark>{:else}{text}{/if}{/each}</small>{/if}
          </span>
          <span class="meta">{index === 0 ? "Top hit" : choice.meta}</span>
        </div>
      {:else}
        <p class="none">No results</p>
      {/each}
      {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    </div>
  {/if}
</dialog>

<style>
  .spotlight {
    width: min(560px, calc(100vw - 32px));
    margin: 18vh auto auto;
    padding: 0;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--ink) 10%, transparent);
    border-radius: 22px;
    color: var(--ink);
    background: color-mix(in srgb, var(--solid-panel, var(--br-panel)) 80%, transparent);
    backdrop-filter: blur(36px) saturate(170%);
    box-shadow: var(--overlay-shadow);
  }
  /* The shared overlay rule (styles.css) sets 12px for every dialog; search is a field, so rounder. */
  :global(:root body) dialog.spotlight {
    border-radius: 22px;
  }
  .spotlight::backdrop {
    background: color-mix(in srgb, var(--shadow-tint) 28%, transparent);
  }
  .field {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 18px;
    color: var(--muted);
  }
  .spotlight.open .field {
    border-bottom: 1px solid color-mix(in srgb, var(--ink) 8%, transparent);
  }
  :global(:root body) .field input.query {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    outline: none;
    color: var(--ink);
    font: 400 22px var(--font-ui);
    letter-spacing: -0.01em;
  }
  .field input::placeholder {
    color: var(--subtle);
  }
  .results {
    display: grid;
    padding: 6px;
  }
  [role="option"] {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 12px;
    border-radius: 10px;
    font-size: 13.5px;
    cursor: pointer;
  }
  [role="option"][data-top="true"] {
    padding: 10px 12px;
    font-size: 15px;
    font-weight: 500;
  }
  [role="option"][aria-selected="true"] {
    background: color-mix(in srgb, var(--accent) 26%, transparent);
  }
  .icon {
    display: inline-grid;
    place-items: center;
    color: var(--violet);
  }
  .label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .label .snippet {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--muted);
    font-size: 12px;
    font-weight: 400;
  }
  mark {
    padding: 0 1px;
    border-radius: 3px;
    color: inherit;
    background: color-mix(in srgb, var(--accent) 34%, transparent);
  }
  .meta {
    margin-left: auto;
    color: var(--subtle);
    font-size: 11.5px;
    white-space: nowrap;
  }
  .none {
    margin: 10px 14px;
    color: var(--muted);
  }
</style>
