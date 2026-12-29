<script lang="ts">
  import { untrack } from "svelte";
  import { api } from "./api";
  import BrandMark from "./BrandMark.svelte";
  import type { CramCourse } from "./cram/courses";
  import { morningBrief } from "./goals/brief.svelte";
  import Icon from "./Icon.svelte";
  import { launchMath, type MathLaunch } from "./math/launch";
  import { activeModules } from "./modules.svelte";
  import { notifier } from "./notifications.svelte";
  import { SOURCE_LABEL, type Notice } from "./notify";
  import { searchPages } from "./places";
  import { sought, type HandHit } from "./ink/sought.svelte";
  import Spot from "./ink/Spot.svelte";
  import { shownTitle } from "./notes/place";
  import { voiceEnabled } from "./rika/rika";
  import { rika } from "./rika/session.svelte";
  import { hitIcon, hitLabel, hitTarget, markName, nameRank, oneLine, plain, searchGroups, searchPath, type Row, type SearchHit, type SearchResult, type Segment } from "./searchHits";
  import StatusDot from "./ui/StatusDot.svelte";
  import { viewEnabled, type AnyView } from "./workspace";
  import type { SaveStatus } from "./workspaceContext.svelte";

  /**
   * The app's one search, the sidebar's first line (Ctrl K). Typed, it lists pages, your things and the few actions that have
   * no button in sight, and last Rika, who is sent what was typed. Pages, actions, mind maps and Cram's courses match by
   * name; your other things (notes, documents, tags, classes, calendar, flashcards and jobs) come from the full-text index.
   * Before anything is typed it lists what is new, the other open tabs and Settings; a dot in it says that something is new.
   */
  type Tab = { id: string; label: string; icon: string; status: SaveStatus | null };
  let { enabled, tabs, onview, onopenjob, onnotice, ontab, onclosetab, onnewtab, onadd, onhelp, onreload, onnewcard, onterminal, ontheme, ondone }: {
    enabled: readonly string[];
    /** The open tabs but the one on screen. */
    tabs: Tab[];
    onview: (view: AnyView) => void;
    onopenjob: (id: number) => void;
    onnotice: (notice: Notice) => void;
    ontab: (id: string) => void;
    onclosetab: (id: string) => void;
    onnewtab: () => void;
    /** Adds a posting; absent when Job applications is off. */
    onadd?: () => void;
    onhelp: () => void;
    /** Reads config.toml again. */
    onreload: () => void;
    /** Opens the quick-add flashcard popover; absent when Flashcards is off. */
    onnewcard?: () => void;
    /** Opens Terminal; absent when its module is off. */
    onterminal?: () => void;
    /** Opens the theme carousel. */
    ontheme: () => void;
    /** Something was chosen, and is about to happen: the bar goes, and what had the keyboard before has it again. */
    ondone: () => void;
  } = $props();

  const LIMIT = 8;
  let field: HTMLInputElement;
  /** It has the keyboard, and its list is there. */
  let active = $state(false);
  let query = $state("");
  let found = $state<SearchHit[]>([]);
  /** The pages it was written on by hand. */
  let written = $state.raw<HandHit[]>([]);
  /** The index is still being asked for what is typed. */
  let asking = $state(false);
  let picked = $state(-1);
  let error = $state("");
  const text = $derived(query.trim().toLowerCase());

  export function focus() {
    field.focus({ preventScroll: true });
    field.select();
  }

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
    ...(notifier.unread ? [{ label: "Mark all read", icon: "bell", run: () => notifier.markAllRead() }] : []),
    { label: "New tab", meta: "Ctrl T", icon: "plus", run: onnewtab },
    { label: "Change theme", meta: "Ctrl Y", icon: "look", run: ontheme },
    { label: "Keyboard shortcuts", meta: "?", icon: "questions", run: onhelp },
    { label: "Reload config.toml", icon: "sync", run: onreload },
  ]);
  const named = (group: Row["group"], label: string, rest: Pick<Row, "meta" | "icon" | "run">): Row => ({ group, label, rank: nameRank(label, text), marks: markName(label, text), ...rest });
  const hits = $derived(!text ? [] : searchGroups([
    ...searchPages(enabled, activeModules.views).map((page) => named("Pages", page.label, { meta: page.place === page.label ? "" : page.place, icon: page.icon, run: () => onview(page.id) })),
    // Two views of the calendar that its header does not offer.
    ...(viewEnabled("calendar", enabled) ? ["Agenda", "Plan"] : []).map((name) => named("Pages", name, { meta: "Calendar", icon: "calendar", run: () => { location.hash = `#calendar/${name.toLowerCase()}`; } })),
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

  /** One line of the list. `off` takes away what it stands for: a tab closes, a notice is done with. */
  type Line = Pick<Row, "label" | "meta" | "icon" | "marks" | "run" | "snippet"> & { id?: string; fresh?: boolean; status?: SaveStatus | null; spot?: HandHit; off?: { label: string; icon: string; run: () => void } };
  const when = (notice: Notice) => {
    const due = new Date(notice.due);
    return Number.isNaN(due.getTime()) ? "" : due.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  };
  /** Clearing a job reminder finishes it; clearing a goal match says it does not matter. */
  const clears = ({ target }: Notice) => (target.kind === "job" ? "Done" : target.kind === "rika" && target.goal_id !== null ? "Not relevant" : "Dismiss");
  const news = $derived(notifier.visible.filter((notice) => !notifier.ledger.read.includes(notice.key)).reverse().map((notice): Line => ({
    id: notice.key, label: notice.title, icon: "bell", marks: [[notice.title, false]], fresh: true,
    // "3 new jobs" says too little by itself: the filters they passed.
    snippet: notice.target.kind === "jobs" ? [[notice.body, false]] : [],
    meta: [notice.body, SOURCE_LABEL[notice.source], when(notice), notifier.ledger.held.includes(notice.key) ? "held" : ""].filter(Boolean).join(" · "),
    run: () => { notifier.read(notice.key); onnotice(notice); },
    off: { label: clears(notice), icon: notice.target.kind === "job" ? "check" : "close", run: () => void notifier.clear(notice) },
  })));
  const others = $derived(tabs.map((tab): Line => ({
    id: tab.id, label: tab.label, meta: "Tab", icon: tab.icon, marks: [[tab.label, false]], status: tab.status, run: () => ontab(tab.id),
    off: { label: "Close", icon: "close", run: () => onclosetab(tab.id) },
  })));
  /** What always stands at the end: Settings, and once something is typed, Rika. */
  const last = $derived.by<Line>(() => {
    const words = query.trim(), label = words ? `Ask Rika “${words}”` : "Settings";
    return { label, meta: "", marks: [[label, false]], icon: words ? "actor-rika" : "settings", run: () => (words ? ask(words) : onview("settings")) };
  });
  /** The page in sight shows it itself. */
  const byHand = $derived(written.filter((hit) => hit.line !== sought.here).map((hit): Line => {
    const label = shownTitle(hit.title), words = query.trim();
    return { id: `hand ${hit.line}`, label, meta: `By hand: ${hit.text}`, icon: "tool-pen", marks: [[label, false]], spot: hit, run: () => sought.open(words, hit) };
  }));
  const groups = $derived<{ label: string; rows: Line[] }[]>(!active ? [] : text
    ? [...hits, ...(byHand.length ? [{ label: "By hand", rows: byHand }] : []), { label: "Rika", rows: [last] }]
    : [{ label: "New", rows: news }, { label: "Open tabs", rows: others }, { label: "Settings", rows: [last] }].filter((group) => group.rows.length));
  const rows = $derived(groups.flatMap((group) => group.rows));
  /** Nothing is chosen for you before you type. */
  const chosen = $derived(Math.min(picked, rows.length - 1));

  /** Sends her what was typed and goes to where she answers. */
  function ask(words: string) {
    void rika.send(words).then((sent) => { if (!sent && !rika.draft) rika.draft = words; });
    onview("rika");
  }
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

  $effect(() => {
    if (!active || !mapsOn) return;
    void api<{ maps: { id: number; title: string }[] }>("/schema").then((result) => { maps = result.maps; }).catch(() => { /* Maps stay reachable through Notes. */ });
    void api<{ courses: CramCourse[] }>("/cram/courses").then((result) => { courses = result.courses; }).catch(() => { /* Courses stay reachable through Study. */ });
  });
  $effect(() => {
    const wanted = query.trim();
    picked = wanted ? 0 : -1;
    entered = false;
    error = "";
    asking = !!wanted;
    if (!wanted) {
      found = [];
      written = [];
      sought.typed = null;
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void api<SearchResult>(searchPath(wanted, LIMIT))
        .then((result) => { if (!cancelled) { found = result.hits; written = result.hand ?? []; sought.typed = { words: wanted, hits: written }; } })
        .catch((cause) => { if (!cancelled) error = (cause as Error).message; })
        .finally(() => { if (!cancelled) asking = false; });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
  /** Enter was pressed while only Rika was left to ask and the index had not answered: a note of that name comes first. */
  let entered = $state(false);
  $effect(() => { if (entered && !asking && !error) untrack(() => run(rows[chosen])); });

  function run(row: Line | undefined) {
    if (!row) return;
    entered = false;
    ondone();
    row.run();
  }
  function key(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const by = event.key === "ArrowDown" ? 1 : -1;
      if (rows.length) picked = chosen < 0 ? (by > 0 ? 0 : rows.length - 1) : (chosen + by + rows.length) % rows.length;
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (asking && text && !hits.length) entered = true;
      else run(rows[chosen]);
    } else if (event.key === "Delete" && !query && rows[chosen]?.off) {
      event.preventDefault();
      rows[chosen].off?.run();
    }
  }
</script>

{#snippet marked(parts: Segment[])}{#each parts as [part, hit], index (index)}{#if hit}<mark>{part}</mark>{:else}{part}{/if}{/each}{/snippet}

<div class="find" role="search">
  <label class="field" data-focus-box title="Ctrl K">
    <span class="cat"><BrandMark size={22} /></span>
    <input bind:this={field} bind:value={query} type="text" role="combobox" aria-expanded={active} aria-controls="search-results" aria-activedescendant={chosen >= 0 && rows.length ? `search-${chosen}` : undefined}
      aria-label="Search" aria-describedby={notifier.unread ? "search-news" : undefined} placeholder="Search" autocomplete="off" spellcheck="false" onkeydown={key}
      onfocus={() => (active = true)} onblur={() => { if (document.hasFocus()) { active = false; query = ""; } }} />
    {#if notifier.unread}<i class="waits"></i><span class="sr-only" id="search-news">{notifier.unread} new</span>{/if}
  </label>
  {#if active}
    <!-- svelte-ignore a11y_interactive_supports_focus (the field keeps the keyboard) -->
    <div class="hits" id="search-results" role="listbox" aria-label="Results" onpointerdown={(event) => event.preventDefault()} onmousedown={(event) => event.preventDefault()}>
      {#each groups as group (group.label)}
        <div role="group" aria-label={group.label} class:spots={group.label === "By hand"}>
          {#each group.rows as row, at (`${row.id ?? ""}${row.meta}:${row.label}:${row.id ? "" : at}`)}
            {@const index = rows.indexOf(row)}
            <div class="row" class:fresh={row.fresh}>
              <!-- svelte-ignore a11y_click_events_have_key_events (keys are handled on the field) -->
              <div id={`search-${index}`} role="option" tabindex="-1" aria-selected={chosen === index} title={row.meta || undefined} onpointermove={() => (picked = index)} onclick={() => run(row)}>
                {#if row.spot}<Spot hit={row.spot} words={query} />{:else if row.fresh}<span class="new"><i class="waits"></i></span>{:else}<Icon name={row.icon} size={17} />{/if}
                <span class="name" class:cut={group.label === "Rika"}><span>{@render marked(row.marks)}</span>{#if row.snippet?.length}<small>{@render marked(row.snippet)}</small>{/if}</span>
                {#if row.status}<StatusDot state={row.status.state} detail={row.status.detail} />{/if}
                {#if row.meta}<span class="sr-only">, {row.meta}</span>{/if}
              </div>
              {#if row.off}<button type="button" class="icon-button" tabindex="-1" aria-hidden="true" title={`${row.off.label} · Delete`} onclick={row.off.run}><Icon name={row.off.icon} size={14} /></button>{/if}
            </div>
          {/each}
        </div>
      {/each}
      {#if error || (!text && notifier.error)}<p role="alert">{error || notifier.error}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .find {
    position: relative;
    z-index: 1;
    flex: none;
  }
  .field {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 34px;
    padding: 0 10px 0 5px;
    border-radius: min(9px, var(--r-panel));
    background: color-mix(in srgb, var(--ink) 9%, transparent);
    cursor: text;
  }
  .field:focus-within {
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink) 34%, transparent);
  }
  .cat {
    display: grid;
    place-items: center;
    flex: none;
    width: 24px;
    height: 24px;
    color: var(--solid-void);
  }
  :global(:root:root:root body) .field input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    background: none;
    outline: none;
  }
  /* The list lies over what is under the field, as wide as the field while the names fit. */
  :global(:root:root body) .hits {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    width: max-content;
    min-width: 100%;
    max-width: min(420px, calc(100vw - 40px));
    max-height: min(560px, calc(100dvh - 80px));
    padding: 5px;
    overflow: hidden auto;
    background: linear-gradient(165deg, color-mix(in srgb, var(--ink) 5%, transparent), transparent 46%), color-mix(in srgb, var(--solid-panel), var(--solid-raised));
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .hits > [role="group"] {
    display: grid;
    gap: 1px;
  }
  .hits > * + * {
    margin-top: 5px;
    padding-top: 5px;
    border-top: 1px solid var(--hairline);
  }
  .row {
    position: relative;
    min-width: 0;
  }
  [role="option"] {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    padding: 0 9px;
    border-radius: var(--r-control);
    color: var(--muted);
    font-size: calc(var(--fs-control) - 1px);
    line-height: 1.4;
    cursor: pointer;
  }
  [role="option"][aria-selected="true"] {
    background: var(--chosen);
    box-shadow: none;
    color: var(--ink);
  }
  /* Written by hand: the spot itself, and under it the page. */
  .hits > .spots {
    grid-template-columns: repeat(auto-fill, 202px);
    width: 420px;
    max-width: 100%;
    gap: 2px;
  }
  .spots [role="option"] {
    display: grid;
    gap: 5px;
    padding: 6px 4px 5px;
    font-size: 12px;
    line-height: 15px;
  }
  .fresh [role="option"] {
    color: var(--ink);
  }
  .new {
    display: grid;
    place-items: center;
    flex: none;
    width: 17px;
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
  /* What is said in it, and the words for Rika, never make the list wider. */
  small,
  .cut > span {
    width: 0;
    min-width: 100%;
  }
  small {
    padding-bottom: 5px;
    color: var(--subtle);
    font-size: var(--fs-label);
  }
  .name:has(small) > span {
    padding-top: 5px;
  }
  mark {
    background: none;
    color: inherit;
    font-weight: 700;
  }
  .row > .icon-button {
    position: absolute;
    top: 3px;
    right: 3px;
    width: 26px;
    height: 26px;
    opacity: 0;
  }
  .row:has(> .icon-button) [role="option"] {
    padding-right: 32px;
  }
  .row:hover > .icon-button {
    opacity: 1;
  }
  @media (hover: none) {
    .row > .icon-button {
      opacity: 1;
    }
  }
  p {
    margin: 0;
    padding: 6px 9px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  @media (max-width: 760px) {
    :global(:root:root body) .hits {
      width: 100%;
      max-width: none;
    }
    [role="option"] {
      min-height: 42px;
    }
  }
</style>
