<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import PageActions from "../PageActions.svelte";
  import { useFocus } from "../rika/focus.svelte";
  import Select from "../ui/Select.svelte";
  import { usePageMenu, usePageTabs, useWorkspaceContext } from "../workspaceContext.svelte";
  import type { BookList, Mixed, Next, SprintHistory } from "./api";
  import BookReview from "./BookReview.svelte";
  import BooksPanel from "./BooksPanel.svelte";
  import { startMathFocus } from "./focus";
  import { defaultStrand, isDue, strandLabel, strandView, upNext, type Topic } from "./graph";
  import HistoryPanel from "./HistoryPanel.svelte";
  import { takeLaunch, type MathLaunch } from "./launch";
  import LessonPanel from "./LessonPanel.svelte";
  import ProblemCard from "./ProblemCard.svelte";
  import { PRACTICE_KEY, practiceOrder, type PracticeOrder } from "./review";
  import { loadSettings, saveSettings, type MathSettings } from "./settings";
  import SettingsPanel from "./SettingsPanel.svelte";
  import SprintPanel from "./SprintPanel.svelte";
  import TextbookCard from "./TextbookCard.svelte";
  import TopicDetail from "./TopicDetail.svelte";
  import TopicGraph from "./TopicGraph.svelte";

  /**
   * Math: one problem, lesson or sprint in the middle of the pane. Topics, History, Books and Settings each open beside
   * it, one at a time. Practice is a mixed review once enough topics are mastered, and whatever is next until then.
   */
  let { demo = false }: { demo?: boolean } = $props();
  const pane = useWorkspaceContext();

  const MODES = [
    { id: "practice", label: "Practice" },
    { id: "sprint", label: "Sprint" },
    { id: "lessons", label: "Lessons" },
  ] as const;
  type Mode = (typeof MODES)[number]["id"];
  const PANELS = { topics: "Topics", history: "History", books: "Books", settings: "Settings" } as const;
  type Panel = keyof typeof PANELS;
  const MODE_KEY = "kitty.math.mode";
  const STRAND_KEY = "kitty.math.strand";

  let mode = $state<Mode>("practice");
  let panel = $state<Panel | null>(null);
  let strand = $state<string | null>(null);
  let storedOrder = $state<string | null>(null);
  try {
    const saved = localStorage.getItem(MODE_KEY);
    if (saved === "sprint" || saved === "lessons") mode = saved;
    strand = localStorage.getItem(STRAND_KEY);
    storedOrder = localStorage.getItem(PRACTICE_KEY);
  } catch { /* Practice, as the server orders it. */ }

  let settings = $state<MathSettings>(loadSettings());
  let topics = $state<Topic[] | null>(null);
  let selected = $state("");
  let next = $state<Next | null>(null);
  let nextLoaded = $state(false);
  let history = $state<SprintHistory | null>(null);
  let error = $state("");
  let historyError = $state("");
  let books = $state<BookList | null>(null);
  let booksError = $state("");
  let mixed = $state<Mixed | null>(null);
  let mixedLoaded = $state(false);
  let mixedAt = $state(0);
  let mixedRun = $state(0);
  let lessonTopic = $state("");
  let lessonRun = $state(0);
  let reviewTopic = $state("");
  let problemRun = $state(0);

  const byId = $derived(Object.fromEntries((topics ?? []).map((topic) => [topic.id, topic])));
  const titles = $derived(Object.fromEntries((topics ?? []).map((topic) => [topic.id, topic.title])));
  // "all" shows every topic; no (or a stale) choice opens a large graph on the selected topic's strand.
  const shownStrand = $derived(strand === "all" ? "" : strand && topics?.some((topic) => topic.strand === strand) ? strand : defaultStrand(topics ?? [], selected));
  const view = $derived(strandView(topics ?? [], shownStrand));
  const strandOptions = $derived([
    { value: "all", label: "All strands", count: topics?.length ?? 0 },
    ...[...new Set((topics ?? []).map((topic) => topic.strand))].map((id) => ({ value: id, label: strandLabel(id), count: (topics ?? []).filter((topic) => topic.strand === id).length })),
  ]);
  const order = $derived<PracticeOrder>(practiceOrder(storedOrder, mixed));
  const mixedOpen = $derived(!!mixed && mixed.mastered >= mixed.needed);
  const item = $derived(mixed?.items[mixedAt]);
  const due = $derived((topics ?? []).filter((topic) => isDue(topic, Date.now())).length);
  const selectedTopic = $derived(byId[selected]);
  const focusTopic = $derived(mode === "lessons" && lessonTopic ? byId[lessonTopic] : selectedTopic);
  useFocus(() => focusTopic ? { kind: "math_topic", id: focusTopic.id, title: focusTopic.title,
    detail: `${MODES.find((item) => item.id === mode)?.label ?? mode} · ${focusTopic.state}${typeof focusTopic.progress === "number" ? ` · ${Math.round(focusTopic.progress * 100)}% learned` : ""}` } : null);
  const lessonChoices = $derived((topics ?? []).filter((topic) => topic.state === "learning" || topic.state === "ready"));

  usePageTabs(() => ({ label: "Math", items: MODES, current: mode, select: (id) => (id === "lessons" && !lessonTopic ? void openNextLesson() : setMode(id as Mode)) }));
  usePageMenu(() => [
    ...(["history", "books", "settings"] as const).map((id) => ({ label: id === "books" && books?.due ? `Books, ${books.due} due` : PANELS[id], onselect: () => show(id) })),
    { separator: true },
    { label: "Mixed review", checked: order === "mixed", disabled: !mixedOpen, onselect: () => setOrder(order === "mixed" ? "next" : "mixed") },
  ]);

  function setMode(value: Mode) {
    mode = value;
    try { localStorage.setItem(MODE_KEY, value); } catch { /* Applies in this session. */ }
  }
  /** Opens `next` beside the work, in place of what was there; null, or the open one again, closes it. */
  function show(next: Panel | null) {
    panel = next === panel ? null : next;
  }
  function setStrand(value: string) {
    strand = value;
    try { localStorage.setItem(STRAND_KEY, value); } catch { /* Applies in this session. */ }
  }
  /** Mixed review turned on or off is remembered over the server's own choice. */
  function setOrder(value: string) {
    storedOrder = value;
    try { localStorage.setItem(PRACTICE_KEY, value); } catch { /* Applies in this session. */ }
  }
  function changeSettings(value: MathSettings) {
    const reload = value.duration_s !== settings.duration_s;
    settings = value;
    saveSettings(value);
    if (reload) void loadHistory();
  }

  async function loadTopics() {
    try {
      topics = (await api<{ topics: Topic[] }>("/math/topics")).topics;
      if (!byId[selected]) selected = upNext(topics, Date.now())[0]?.topic.id ?? topics[0]?.id ?? "";
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  async function loadNext() {
    try {
      const result = await api<Next | { kind: null }>("/math/next");
      next = result.kind ? (result as Next) : null;
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      nextLoaded = true;
    }
  }
  async function loadHistory() {
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      history = await api<SprintHistory>(`/math/sprints/history?${new URLSearchParams({ duration_s: String(settings.duration_s), timezone })}`);
      historyError = "";
    } catch (cause) {
      historyError = (cause as Error).message;
    }
  }
  async function loadBooks() {
    try {
      books = await api<BookList>("/math/books");
      booksError = "";
    } catch (cause) {
      booksError = (cause as Error).message;
    }
  }
  async function loadMixed() {
    try {
      mixed = await api<Mixed>("/math/mixed");
    } catch (cause) {
      error = `Mixed review is unavailable: ${(cause as Error).message}`;
    } finally {
      mixedLoaded = true;
    }
  }
  /** The next item of the mixed review; a round's end shows its done card. */
  function advance() {
    mixedAt += 1;
    void loadBooks();
  }
  async function newRound() {
    await loadMixed();
    mixedAt = 0;
    mixedRun += 1;
  }

  /** Practice can start the focus timer on Math (Settings), never interrupting one already running. */
  async function practising() {
    if (!settings.focus) return;
    try {
      await startMathFocus();
    } catch (cause) {
      error = `The focus timer didn't start: ${(cause as Error).message}`;
    }
  }

  function openLesson(id: string) {
    lessonTopic = id;
    lessonRun += 1;
    setMode("lessons");
    void practising();
  }
  function openReview(id: string) {
    reviewTopic = id;
    problemRun += 1;
    setMode("practice");
  }
  async function openNextLesson() {
    if (!nextLoaded) await loadNext();
    if (!topics) await loadTopics();
    const id = next?.kind === "lesson" ? next.topic_id : lessonChoices[0]?.id;
    if (id) openLesson(id);
    else setMode("lessons");
  }
  function launch(kind: MathLaunch | null) {
    if (kind === "sprint") setMode("sprint");
    else if (kind === "lesson") void openNextLesson();
    else if (kind === "practice") setMode("practice");
  }
  async function nextProblem() {
    reviewTopic = "";
    await loadNext();
    problemRun += 1;
  }

  export function handleKey(event: KeyboardEvent): boolean {
    if (!pane.active || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return false;
    const target = event.target as HTMLElement | null;
    if (event.defaultPrevented || target?.closest("input,textarea,select,math-field,[contenteditable=true],[role=dialog],[role=menu],[role=listbox]")) return false;
    const next = event.key === "[" ? "topics" : event.key === "]" ? "history" : event.key === "Escape" && panel ? null : undefined;
    if (next !== undefined) {
      event.preventDefault();
      show(next);
      return true;
    }
    return false;
  }

  onMount(() => {
    // Launchers (Ctrl K, home's next step) leave a request; Math always mounts afresh to take it.
    const pending = takeLaunch();
    if (pending !== "lesson") launch(pending);
    void Promise.all([loadTopics(), loadNext(), loadHistory(), loadBooks(), loadMixed()]).then(() => { if (pending === "lesson") launch(pending); });
  });
</script>

<PageActions>
  <button type="button" class="icon-button topics" aria-label="Topics" title={due ? `Topics, ${due} to review` : "Topics"} aria-expanded={panel === "topics"} onclick={() => show("topics")}
    ><Icon name="schema" size={16} />{#if due}<i></i>{/if}</button>
</PageActions>

<section class="math" class:beside={panel} aria-label="Math" data-fills-window>
  <div class="work" role="region" aria-label={mode === "sprint" ? "Sprint" : mode === "lessons" ? "Lessons" : "Practice"}>
    {#if error}<p class="error-banner" role="alert">{error}<button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (error = "")}><Icon name="close" size={14} /></button></p>{/if}
    {#if mode === "sprint"}
      <SprintPanel {settings} {history} onrecorded={loadHistory} onstart={practising} />
    {:else if mode === "lessons"}
      {#if lessonTopic && byId[lessonTopic]}
        {#key lessonRun}
          <LessonPanel topicId={lessonTopic} {demo} {titles} onchange={loadTopics} ondone={() => { lessonTopic = ""; setMode("practice"); void nextProblem(); }} />
        {/key}
      {:else if topics && lessonChoices.length}
        <ul class="choices" aria-label="Open lessons">
          {#each lessonChoices as topic (topic.id)}<li><button type="button" class="choice" onclick={() => openLesson(topic.id)}>{topic.title}<Icon name="arrow" size={15} /></button></li>{/each}
        </ul>
      {:else if topics}<EmptyState title="Every open topic is mastered" />{/if}
    {:else if reviewTopic && byId[reviewTopic]}
      {#key problemRun}
        <ProblemCard topicId={reviewTopic} {demo} title={byId[reviewTopic].title} ongraded={loadTopics} onnext={nextProblem} />
      {/key}
    {:else if !nextLoaded || !mixedLoaded}
      <span class="sr-only" role="status">Finding what is next…</span>
    {:else if order === "mixed" && mixed}
      {#if item}
        {@const nextLabel = mixedAt === mixed.items.length - 1 ? "Finish" : "Next"}
        <div class="round" data-mixed-item={mixedAt} data-kind={item.kind} data-strategy={item.strategy}>
          <div class="progress">
            <span class="meter" style:--share={mixedAt / mixed.items.length}><i></i></span><span data-mixed-progress>{mixedAt + 1} of {mixed.items.length}</span>
          </div>
          {#key `${mixedRun}-${mixedAt}`}
            {#if item.kind === "topic"}
              <ProblemCard topicId={item.topic_id} {demo} title={item.title} {nextLabel} ongraded={loadTopics} onnext={advance} />
            {:else if item.kind === "textbook"}
              <TextbookCard exerciseId={item.exercise_id} {titles} {nextLabel} onnext={advance} />
            {:else}
              {@const entry = books?.problems.find((row) => String(row.id) === String(item.entry_id))}
              {#if entry}
                <BookReview {entry} {nextLabel} onreviewed={() => void loadBooks()} onnext={advance} />
              {:else if books || booksError}
                <div class="card"><h2>{item.label}</h2><p>{booksError || "This problem is no longer in your books."}</p><button type="button" class="button" onclick={advance}>Skip</button></div>
              {/if}
            {/if}
          {/key}
        </div>
      {:else}
        <div class="card" data-mixed-done>
          <h2>{mixed.items.length ? "Round done" : "Nothing is due"}</h2>
          <button type="button" class="button primary" onclick={newRound}>Another round</button>
        </div>
      {/if}
    {:else if next?.kind === "review"}
      {#key problemRun}
        <ProblemCard topicId={next.topic_id} {demo} title={next.title} ongraded={loadTopics} onnext={nextProblem} />
      {/key}
    {:else if next?.kind === "lesson"}
      <div class="card" data-next-lesson={next.topic_id}>
        <p>Next lesson</p>
        <h2>{next.title}</h2>
        <button type="button" class="button primary" onclick={() => next && openLesson(next.topic_id)}>Start the lesson</button>
      </div>
    {:else}
      <EmptyState title="Nothing is due">
        {#snippet actions()}<button type="button" class="button" onclick={() => setMode("sprint")}>Sprint</button>{/snippet}
      </EmptyState>
    {/if}
  </div>

  {#if panel}
    <aside aria-label={PANELS[panel]}>
      <header>
        <h2>{PANELS[panel]}</h2>
        {#if panel === "topics" && strandOptions.length > 2}<Select label="Strand" options={strandOptions} value={shownStrand || "all"} onchange={setStrand} />{/if}
        <button type="button" class="icon-button" aria-label={`Close ${PANELS[panel].toLowerCase()}`} onclick={() => show(null)}><Icon name="close" size={15} /></button>
      </header>
      {#if panel === "topics"}
        {#if topics?.length}
          <TopicGraph topics={view.topics} outside={view.outside} {selected} onselect={(id) => (selected = id)} />
          <!-- A lesson or review runs in the middle of the pane, so Topics gets out of its way. -->
          {#if selectedTopic}<TopicDetail topic={selectedTopic} {topics} onlesson={(id) => { show(null); openLesson(id); }} onreview={(id) => { show(null); openReview(id); }} />{/if}
        {:else if topics}<p>No topics yet.</p>{/if}
      {:else if panel === "history"}<HistoryPanel {history} {settings} error={historyError} />
      {:else if panel === "books"}<BooksPanel {books} topics={topics ?? []} error={booksError} onchange={loadBooks} />
      {:else}<SettingsPanel {settings} onchange={changeSettings} />{/if}
    </aside>
  {/if}
</section>

<style>
  .math {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  }
  .math.beside {
    grid-template-columns: minmax(0, 1fr) min(440px, 42%);
  }
  .topics {
    position: relative;
  }
  .topics i {
    position: absolute;
    top: 5px;
    right: 4px;
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
    background: var(--warning);
  }
  /* The one thing being worked on, in the middle of the pane until it is taller than it. */
  .work {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
    padding: 24px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .work > :global(:not(.error-banner)) {
    margin-block: auto;
  }
  .error-banner {
    width: min(100%, 640px);
    margin: 0;
  }
  .error-banner button {
    margin-left: auto;
  }
  .round {
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 40px;
    width: min(100%, 640px);
  }
  .progress {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .progress .meter {
    flex: 1;
    height: 6px;
  }
  .card {
    display: grid;
    justify-items: center;
    gap: 8px;
    text-align: center;
  }
  .card h2 {
    margin: 0;
    font-size: calc(var(--fs-title) * 1.6);
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .card .button {
    margin-top: 16px;
  }
  .choices {
    width: min(100%, 560px);
    margin-inline: 0;
    padding: 0;
    list-style: none;
  }
  .choices li + li {
    border-top: 1px solid var(--hairline);
  }
  .choices button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: 48px;
    padding: 0 10px;
    background: none;
    font-size: var(--fs-heading);
    text-align: left;
  }
  .choices :global(svg) {
    color: var(--muted);
  }
  aside {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 16px;
    min-width: 0;
    padding: 12px 20px 20px;
    overflow-y: auto;
    overscroll-behavior: contain;
    border-left: 1px solid var(--hairline);
  }
  aside > header {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: var(--control-h);
  }
  aside h2 {
    margin: 0 auto 0 0;
  }
  @media (max-width: 760px) {
    .math.beside {
      grid-template-columns: minmax(0, 1fr);
    }
    .beside .work {
      display: none;
    }
    .work {
      padding: 18px 14px;
    }
    aside {
      padding-inline: 14px;
      border-left: 0;
    }
  }
</style>
