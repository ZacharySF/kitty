<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { api } from "./api";
  import { caretIn } from "./caret";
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
  import { computerIcon, computerPlace, hitIcon, hitLabel, hitTarget, markName, nameRank, oneLine, plain, searchGroups, searchPath, type ComputerHit, type Row, type SearchHit, type SearchResult, type Segment } from "./searchHits";
  import StatusDot from "./ui/StatusDot.svelte";
  import { viewEnabled, type AnyView } from "./workspace";
  import type { SaveStatus } from "./workspaceContext.svelte";

  /**
   * The app's one search (Ctrl K, the sidebar's first line), in the middle over the blurred page. Typed, it lists pages, your
   * things and the few actions that have no button in sight, then programs, files and folders of this computer, and last Rika,
   * who is sent what was typed. Pages, actions, mind maps, Cram's courses and what is on this computer match by name; your
   * other things (notes, documents, tags, classes, calendar, flashcards and jobs) come from the full-text index. Before
   * anything is typed it lists what is new and the other open tabs, if there are any.
   */
  type Tab = { id: string; label: string; icon: string; status: SaveStatus | null };
  let { enabled, tabs, onclose, onproblem, onview, onopenjob, onnotice, ontab, onclosetab, onnewtab, onadd, onhelp, onreload, onnewcard, onterminal, ontheme }: {
    enabled: readonly string[];
    /** It is closed, and what had the keyboard before has it again. What was chosen in it happens after this. */
    onclose: () => void;
    /** Something of this computer did not open, and why. */
    onproblem: (why: string) => void;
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
  } = $props();

  const LIMIT = 8;
  /** With what this computer has it lists so many rows, but at least a few of its. */
  const ROWS = 10, FEW = 3;
  /** Enter does not wait longer than this for what this computer has, in ms: the first list of it takes a moment. */
  const PATIENCE = 600;
  let dialog: HTMLDialogElement;
  let query = $state("");
  let found = $state<SearchHit[]>([]);
  /** The pages it was written on by hand. */
  let written = $state.raw<HandHit[]>([]);
  /** What this computer has. */
  let near = $state.raw<ComputerHit[]>([]);
  /** Not everything has answered yet for what is typed. */
  let asking = $state(false);
  /** The row that was chosen, and where it stood: rows that come later only move it, and when it goes the next has its turn. */
  let picked = $state.raw<{ id: string; at: number } | null>(null);
  let error = $state("");
  const text = $derived(query.trim().toLowerCase());

  let caret: (() => void) | null = null;
  /** The press under way began beside the window: marking what was typed may end there too. */
  let beside = false;
  onMount(() => {
    caret = caretIn(document.activeElement);
    dialog.showModal();
    // Its list takes a moment to make: it is ready by the time something is typed.
    void api("/computer").catch(() => { /* Not here: the search does without. */ });
    return () => { sought.typed = null; };
  });
  function end() {
    // The browser gives the keyboard back to what had it, a text with its caret at the start.
    dialog.close();
    // Nothing had it: what is typed next is for the page.
    if (dialog.contains(document.activeElement) || document.activeElement === document.body) document.getElementById("main-content")?.focus({ preventScroll: true });
    caret?.();
    onclose();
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
  const named = (group: Row["group"], label: string, rest: Pick<Row, "id" | "meta" | "icon" | "run">): Row => ({ group, label, rank: nameRank(label, text), marks: markName(label, text), ...rest });
  const hits = $derived(!text ? [] : searchGroups([
    ...searchPages(enabled, activeModules.views).map((page) => named("Pages", page.label, { id: `page ${page.id}`, meta: page.place === page.label ? "" : page.place, icon: page.icon, run: () => onview(page.id) })),
    // Two views of the calendar that its header does not offer.
    ...(viewEnabled("calendar", enabled) ? ["Agenda", "Plan"] : []).map((name) => named("Pages", name, { id: `page ${name}`, meta: "Calendar", icon: "calendar", run: () => { location.hash = `#calendar/${name.toLowerCase()}`; } })),
    ...actions.map((action) => named("Actions", action.label, { id: `action ${action.label}`, meta: action.meta ?? "", icon: action.icon, run: action.run })),
    ...maps.map((map) => named("Your things", map.title, { id: `map ${map.id}`, meta: "Mind map", icon: "schema", run: () => openMap(map.id) })),
    ...courses.map((course) => named("Your things", course.title, { id: `course ${course.id}`, meta: "Course", icon: "study", run: () => { location.hash = `#study/c/${encodeURIComponent(course.id)}`; } })),
    ...found.map((hit): Row => ({
      group: "Your things", id: `${hit.kind} ${hit.id}`, label: plain(hit.title_marks) || hit.title || "Untitled", meta: hitLabel(hit), icon: hitIcon(hit),
      marks: hit.title_marks.length ? hit.title_marks : [[hit.title || "Untitled", false]], run: () => open(hit),
      // What it says there is worth a line only when its title does not hold the words.
      snippet: hit.title_marks.some(([, hitIt]) => hitIt) ? [] : oneLine(hit.snippet),
    })),
  ], LIMIT));

  /** One line of the list. `off` takes away what it stands for: a tab closes, a notice is done with. */
  type Line = Pick<Row, "id" | "label" | "meta" | "icon" | "marks" | "run" | "snippet"> & { fresh?: boolean; status?: SaveStatus | null; spot?: HandHit; where?: string; off?: { label: string; icon: string; run: () => void } };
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
    meta: [notice.target.kind === "jobs" ? "" : notice.body, SOURCE_LABEL[notice.source], when(notice), notifier.ledger.held.includes(notice.key) ? "held" : ""].filter(Boolean).join(" · "),
    run: () => { notifier.read(notice.key); onnotice(notice); },
    off: { label: clears(notice), icon: notice.target.kind === "job" ? "check" : "close", run: () => void notifier.clear(notice) },
  })));
  const others = $derived(tabs.map((tab): Line => ({
    id: tab.id, label: tab.label, meta: "", icon: tab.icon, marks: [[tab.label, false]], status: tab.status, run: () => ontab(tab.id),
    off: { label: "Close", icon: "close", run: () => onclosetab(tab.id) },
  })));
  /** What always stands at the end. */
  const last = $derived.by<Line>(() => {
    const words = query.trim(), label = `Ask Rika “${words}”`;
    return { id: "rika", label, meta: "", marks: [[label, false]], icon: "actor-rika", run: () => ask(words) };
  });
  /** The page in sight shows it itself. */
  const byHand = $derived(written.filter((hit) => hit.line !== sought.here).map((hit): Line => {
    const label = shownTitle(hit.title), words = query.trim();
    return { id: `hand ${hit.line}`, label, meta: `By hand: ${hit.text}`, icon: "tool-pen", marks: [[label, false]], spot: hit, run: () => sought.open(words, hit) };
  }));
  const onComputer = $derived(near.slice(0, Math.max(FEW, ROWS - hits.reduce((sum, group) => sum + group.rows.length, 0))).map((hit): Line => ({
    id: hit.open, label: hit.name, meta: computerPlace(hit), where: hit.place, marks: markName(hit.name, text), icon: computerIcon(hit),
    run: () => void api("/computer/open", { open: hit.open }).catch((cause: Error) => onproblem(cause.message)),
  })));
  const groups = $derived<{ label: string; rows: Line[] }[]>((text
    ? [...hits, { label: "By hand", rows: byHand }, { label: "On this computer", rows: onComputer }, { label: "Rika", rows: [last] }]
    : [{ label: "New", rows: news }, { label: "Open tabs", rows: others }]).filter((group) => group.rows.length));
  const rows = $derived(groups.flatMap((group) => group.rows));
  /** Before you type nothing is chosen for you, then the first row until you choose another. */
  const chosen = $derived.by(() => {
    if (!picked) return text ? 0 : -1;
    const { id, at } = picked, now = rows.findIndex((row) => row.id === id);
    return now < 0 ? Math.min(at, rows.length - 1) : now;
  });
  const pick = (at: number) => { picked = rows[at] ? { id: rows[at].id, at } : null; };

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

  // It can open before the modules are read.
  $effect(() => {
    if (!mapsOn) return;
    void api<{ maps: { id: number; title: string }[] }>("/schema").then((result) => { maps = result.maps; }).catch(() => { /* Maps stay reachable through Notes. */ });
    void api<{ courses: CramCourse[] }>("/cram/courses").then((result) => { courses = result.courses; }).catch(() => { /* Courses stay reachable through Study. */ });
  });
  $effect(() => {
    const wanted = query.trim();
    picked = null;
    entered = false;
    error = "";
    asking = !!wanted;
    if (!wanted) {
      found = [];
      written = [];
      near = [];
      sought.typed = null;
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      const index = api<SearchResult>(searchPath(wanted, LIMIT))
        .then((result) => { if (!cancelled) { found = result.hits; written = result.hand ?? []; sought.typed = { words: wanted, hits: written }; } })
        .catch((cause) => { if (!cancelled) error = (cause as Error).message; });
      const computer = api<{ hits: ComputerHit[] }>(`/computer?q=${encodeURIComponent(wanted.slice(0, 80))}`)
        .then((result) => { if (!cancelled) near = result.hits; }, () => { if (!cancelled) near = []; });
      void Promise.all([index, Promise.race([computer, new Promise((done) => setTimeout(done, PATIENCE))])]).then(() => { if (!cancelled) asking = false; });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
  /** Enter was pressed while only Rika was left to ask and not everything had answered: a note of that name comes first. */
  let entered = $state(false);
  $effect(() => { if (entered && !asking && !error) untrack(() => run(rows[chosen])); });

  function run(row: Line | undefined) {
    if (!row) return;
    entered = false;
    end();
    row.run();
  }
  function key(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const by = event.key === "ArrowDown" ? 1 : -1;
      if (rows.length) pick(chosen < 0 ? (by > 0 ? 0 : rows.length - 1) : (chosen + by + rows.length) % rows.length);
      void tick().then(() => dialog.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (asking && !picked && rows[chosen] === last) entered = true;
      else run(rows[chosen]);
    } else if (event.key === "Delete" && !query && rows[chosen]?.off) {
      event.preventDefault();
      rows[chosen].off?.run();
    }
  }
</script>

{#snippet marked(parts: Segment[])}{#each parts as [part, hit], index (index)}{#if hit}<mark>{part}</mark>{:else}{part}{/if}{/each}{/snippet}

<dialog bind:this={dialog} class="search" aria-label="Search rika!" oncancel={(event) => { event.preventDefault(); end(); }}
  onpointerdown={(event) => (beside = event.target === dialog)} onclick={(event) => { if (beside && event.target === dialog) end(); }}>
  <div class="field" class:open={groups.length}>
    <Icon name="search" size={18} />
    <input bind:value={query} type="text" role="combobox" aria-expanded={rows.length > 0} aria-controls="search-results" aria-activedescendant={chosen >= 0 && rows.length ? `search-${chosen}` : undefined}
      aria-label="Search" placeholder="Search" autocomplete="off" spellcheck="false" onkeydown={key} />
  </div>
  {#if groups.length || error || notifier.error}
    <!-- svelte-ignore a11y_interactive_supports_focus (the field keeps the keyboard) -->
    <div class="hits" id="search-results" role="listbox" aria-label="Results" onpointerdown={(event) => event.preventDefault()} onmousedown={(event) => event.preventDefault()}>
      {#each groups as group (group.label)}
        <div role="group" aria-label={group.label} class:spots={group.label === "By hand"}>
          {#if group.label !== "Rika"}<span class="label" aria-hidden="true">{group.label}</span>{/if}
          {#each group.rows as row (row.id)}
            {@const index = rows.indexOf(row)}
            <div class="row" class:fresh={row.fresh}>
              <!-- svelte-ignore a11y_click_events_have_key_events (keys are handled on the field) -->
              <div id={`search-${index}`} role="option" tabindex="-1" aria-selected={chosen === index} onpointermove={() => pick(index)} onclick={() => run(row)}>
                {#if row.spot}<Spot hit={row.spot} words={query} />{:else if row.fresh}<span class="new"><i class="waits"></i></span>{:else}<Icon name={row.icon} size={16} />{/if}
                <span class="name"><span>{@render marked(row.marks)}</span>{#if row.snippet?.length}<small>{@render marked(row.snippet)}</small>{/if}</span>
                {#if row.status}<StatusDot state={row.status.state} detail={row.status.detail} />{/if}
                {#if row.meta}<span class={row.spot ? "sr-only" : "meta"} title={row.where}>{row.meta}</span>{/if}
              </div>
              {#if row.off}<button type="button" class="icon-button" tabindex="-1" aria-hidden="true" title={`${row.off.label} · Delete`} onclick={row.off.run}><Icon name={row.off.icon} size={14} /></button>{/if}
            </div>
          {/each}
        </div>
      {/each}
      {#if error || notifier.error}<p role="alert">{error || notifier.error}</p>{/if}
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
  .field.open {
    border-bottom: 1px solid var(--hairline);
  }
  :global(:root:root body) .field input {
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
  :global(:root body) .search .hits {
    min-height: 0;
    padding: 6px;
    overflow: hidden auto;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .label {
    display: block;
    grid-column: 1 / -1;
    padding: 9px 12px 4px;
    color: var(--subtle);
    font-size: var(--fs-label);
  }
  .row {
    position: relative;
    min-width: 0;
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
    background: var(--chosen);
    box-shadow: none;
  }
  [role="option"] > :global(svg) {
    flex: none;
    color: var(--muted);
  }
  /* Written by hand: the spot itself, and under it the page. */
  .hits > .spots {
    display: grid;
    grid-template-columns: repeat(auto-fill, 194px);
    gap: 2px;
  }
  .spots [role="option"] {
    display: grid;
    gap: 5px;
    padding: 0 0 5px;
    font-size: 12px;
    line-height: 15px;
    text-align: center;
  }
  .new {
    display: grid;
    place-items: center;
    flex: none;
    width: 16px;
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
    max-width: 50%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  mark {
    background: none;
    color: inherit;
    font-weight: 650;
  }
  .row > .icon-button {
    position: absolute;
    top: calc(50% - 14px);
    right: 6px;
    width: 28px;
    height: 28px;
    opacity: 0;
  }
  .row:has(> .icon-button) [role="option"] {
    padding-right: 42px;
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
    padding: 12px;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  @media (max-width: 760px) {
    [role="option"] {
      min-height: 42px;
    }
  }
</style>
