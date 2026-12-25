<script lang="ts">
  import { onMount, tick } from "svelte";
  import { answerFor, isOwn, readAnswers, withAnswer, type SavedAnswer } from "./answers";
  import { api, type TaskRecord } from "./api";
  import ConfirmDialog from "./ConfirmDialog.svelte";
  import EmptyState from "./EmptyState.svelte";
  import FormLessons from "./FormLessons.svelte";
  import Icon from "./Icon.svelte";
  import Loader from "./Loader.svelte";
  import PageActions from "./PageActions.svelte";
  import TaskStatus from "./TaskStatus.svelte";
  import { usePageMenu, useWorkspaceContext } from "./workspaceContext.svelte";

  /** What application forms ask, and your answers: the ones without an answer first. */
  let { demo = false }: { demo?: boolean } = $props();
  const pane = useWorkspaceContext();
  type Question = { id: number; text: string; kind: string; companies: string[]; choices: string[] };
  type Row = { key: string; text: string; from: string; choices: string[]; saved: SavedAnswer | undefined; /** Answered by Your details. */ known: boolean };
  /** A list this long is searched, not read. */
  const MANY = 12;

  let questions = $state<Question[] | null>(null);
  let config = $state<{ version: string; text: string } | null>(null);
  let search = $state("");
  let error = $state("");
  let busy = $state(false);
  let task = $state<TaskRecord | null>(null);
  /** The open row (or "new"), and the answer as it is being written. */
  let open = $state<string | null>(null);
  let text = $state("");
  let draft = $state("");
  let dialog: ConfirmDialog;

  const rows = $derived.by<Row[]>(() => {
    const answers = config ? readAnswers(config.text) : [];
    const asked = (questions ?? []).map((item) => ({
      key: `q${item.id}`, text: item.text, choices: item.choices, from: item.companies.slice(0, 2).join(", "), saved: answerFor(item.text, answers), known: item.kind === "profile",
    }));
    // An answer no stored question uses is still one a form may ask for.
    const used = new Set(asked.filter((row) => row.saved && isOwn(row.text, row.saved)).map((row) => row.saved));
    return [...asked, ...answers.flatMap((saved, index) => (used.has(saved) ? [] : [{ key: `a${index}`, text: saved.question, choices: [], from: saved.only.join(", "), saved, known: false }]))];
  });
  const needle = $derived(search.trim().toLowerCase());
  const shown = $derived(rows.filter((row) => !needle || `${row.text}\n${row.saved?.answer ?? ""}\n${row.from}`.toLowerCase().includes(needle)));
  const groups = $derived([
    { title: "Needs your answer", rows: shown.filter((row) => !row.saved && !row.known) },
    { title: "Answered", rows: shown.filter((row) => row.saved || row.known) },
  ].filter((group) => group.rows.length));
  const unsaved = $derived(open === "new" ? !!(text || draft) : !!open && draft !== (rows.find((row) => row.key === open)?.saved?.answer ?? ""));
  $effect(() => {
    pane.setStatus(unsaved ? { state: "unsaved" } : null);
    return () => pane.setStatus(null);
  });

  async function load() {
    try {
      const [found, saved] = await Promise.all([api<{ questions: Question[] }>("/questions"), api<{ version: string; text: string }>("/profile/config?section=answers")]);
      questions = found.questions;
      config = saved;
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  onMount(() => void load());
  async function run(work: () => Promise<unknown>): Promise<boolean> {
    busy = true;
    error = "";
    try {
      await work();
      await load();
      return true;
    } catch (cause) {
      error = (cause as Error).message;
      return false;
    } finally {
      busy = false;
    }
  }
  const add = (question: string, answer: string) => api("/profile/answer", { question, answer, version: config?.version, confirm: true });

  /** What is being written stays until it is saved or cancelled. */
  async function show(key: string, answer = "") {
    if (unsaved) return;
    if (open === key) return close();
    [open, text, draft] = [key, "", answer];
    await tick();
    document.getElementById(key === "new" ? "new-question" : `answer-${key}`)?.focus();
  }
  function close() {
    const key = open;
    open = null;
    text = draft = "";
    void tick().then(() => document.getElementById(`question-${key}`)?.focus());
  }
  async function save(row: Row) {
    const file = config;
    if (!file || !draft.trim()) return;
    const { saved } = row;
    // An answer found through a phrase stays as it is for the other questions; this one gets its own.
    const done = await run(() => saved && (isOwn(row.text, saved) || saved.only.length)
      ? api("/profile/config", { section: "answers", text: withAnswer(file.text, saved, draft.trim()), version: file.version, confirm: true })
      : add(row.text, draft));
    if (done) close();
  }
  async function create() {
    const [question, answer] = [text, draft];
    const done = await run(async () => {
      await api("/questions", { text: question });
      if (answer.trim()) await add(question, answer);
    });
    if (done) close();
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
  }
  const collect = () => dialog.ask({
    title: "Look for questions?", text: "Reads the public forms of the jobs you found. Nothing is filled in or sent.", confirm: "Look",
    run: async () => {
      await run(async () => { task = await api<TaskRecord>("/questions/collect", { confirmed: true, limit: 100, states: ["new", "queued"], tiers: ["A", "B"] }); });
    },
  });
  usePageMenu(() => [{ label: "Look for questions", icon: "search", disabled: demo || busy || task?.status === "running", onselect: collect }]);
</script>

<PageActions><button class="button" onclick={() => void show("new")}><Icon name="plus" size={15} />Add</button></PageActions>

{#snippet buttons(ready: boolean, from = "")}
  <div class="acts"><small>{from}</small><button type="button" class="button" onclick={close}>Cancel</button><button class="button primary" disabled={busy || !ready}>Save</button></div>
{/snippet}

<div class="answers">
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if task}<TaskStatus {task} label="Looking for questions" oncomplete={(result) => { task = result.error ? result : null; void load(); }} />{/if}
  <FormLessons {demo} />
  {#if open === "new"}<form class="slab new" onsubmit={(event) => { event.preventDefault(); void create(); }}>
      <input id="new-question" aria-label="Question" required maxlength="4000" placeholder="Question" bind:value={text} onkeydown={escape} />
      <textarea aria-label="Your answer" rows="3" maxlength="10000" placeholder="Your answer" bind:value={draft} onkeydown={escape}></textarea>
      {@render buttons(!!text.trim())}
    </form>{/if}
  {#if rows.length > MANY}<label class="search-field"><Icon name="search" size={15} /><input type="search" aria-label="Search" placeholder="Search" bind:value={search} /></label>{/if}
  {#if !questions}{#if !error}<Loader label="Loading questions…" />{/if}
  {:else if !groups.length && open !== "new"}<EmptyState title={needle ? "Nothing found" : "No questions yet"} level={2} />{/if}
  {#each groups as group (group.title)}
    <section aria-label={group.title}>
      <h2>{group.title}<small>{group.rows.length}</small></h2>
      <ul class="slab">
        {#each group.rows as row (row.key)}
          <li>
            <button type="button" id={`question-${row.key}`} class="question" aria-expanded={open === row.key} disabled={row.known && !row.saved} onclick={() => show(row.key, row.saved?.answer)}>
              <b>{row.text}</b>
              {#if open !== row.key}<span>{row.saved?.answer ?? (row.known ? "From your details" : row.from)}</span>{/if}
            </button>
            {#if open === row.key}<form onsubmit={(event) => { event.preventDefault(); void save(row); }}>
                {#if row.choices.length}<div class="choices">{#each row.choices as option (option)}<button type="button" class="button" aria-pressed={draft === option} onclick={() => (draft = option)}>{option}</button>{/each}</div>{/if}
                <textarea id={`answer-${row.key}`} aria-label="Your answer" rows="3" maxlength="10000" required placeholder="Your answer" bind:value={draft} onkeydown={escape}></textarea>
                {@render buttons(!!draft.trim() && draft !== row.saved?.answer, row.from)}
              </form>{/if}
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</div>

<ConfirmDialog bind:this={dialog} />

<style>
  .answers {
    display: grid;
    gap: 14px;
    max-width: 820px;
    margin: 14px auto 0;
  }
  .error-banner {
    margin: 0;
  }
  .search-field {
    height: 40px;
  }
  h2 {
    margin: 16px 0 10px;
    font-size: 17px;
    font-weight: 620;
  }
  h2 small {
    margin-left: 9px;
    color: var(--subtle);
    font-size: 14px;
    font-weight: 500;
  }
  ul {
    margin: 0;
    padding: 6px;
    list-style: none;
  }
  .question {
    display: grid;
    gap: 3px;
    width: 100%;
    padding: 12px 14px;
    border-radius: min(10px, var(--r-card));
    background: none;
    font: 400 14px / 1.45 var(--font-ui);
    text-align: left;
    overflow-wrap: anywhere;
    opacity: 1;
  }
  .question:hover:not(:disabled, [aria-expanded="true"]) {
    background: var(--wash);
  }
  .question:disabled {
    cursor: default;
  }
  .question b {
    font-size: 15px;
    font-weight: 600;
  }
  .question span {
    display: -webkit-box;
    overflow: hidden;
    color: var(--muted);
    white-space: pre-line;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  form {
    display: grid;
    gap: 10px;
    padding: 0 14px 12px;
  }
  .new {
    padding: 16px 20px;
  }
  textarea {
    width: 100%;
    resize: vertical;
    font-size: 14px;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .choices .button {
    height: auto;
    min-height: var(--control-h);
    padding-block: 6px;
    line-height: 1.3;
    text-align: left;
    white-space: normal;
  }
  .acts {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .acts small {
    flex: 1;
    min-width: 0;
    color: var(--subtle);
    font-size: 13px;
  }
  @media (max-width: 760px) {
    .answers {
      margin-top: 0;
    }
  }
</style>
