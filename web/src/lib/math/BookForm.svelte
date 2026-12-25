<script lang="ts" module>
  import type { Rating } from "./api";

  export type BookFields = { book: string; section: string; problem: string; answer: string; confidence: Rating; topic_id: string };
</script>

<script lang="ts">
  import Select from "../ui/Select.svelte";
  import { strandLabel, type Topic } from "./graph";
  import { bookSuggestions, CONFIDENCE, entryProblem } from "./review";

  /**
   * Log (or edit) one of your own books' problems: where it is, your answer, how sure you were, and the topic it
   * practises. Never the problem's text, which is the book's.
   */
  let {
    initial,
    books,
    topics,
    confidence: asks = true,
    label,
    saveLabel,
    onsave,
    oncancel,
  }: {
    initial?: Partial<BookFields>;
    /** Books logged before, most used first. */
    books: string[];
    topics: Topic[];
    /** A new entry asks how sure you were (its first rating); an edit doesn't. */
    confidence?: boolean;
    label: string;
    saveLabel: string;
    /** Throws the backend's message on failure; the form keeps its fields. */
    onsave: (fields: BookFields) => Promise<void>;
    oncancel?: () => void;
  } = $props();
  const uid = $props.id();

  // The form starts from `initial` once; it is a draft from then on.
  const start = (() => initial)();
  let book = $state(start?.book ?? "");
  let section = $state(start?.section ?? "");
  let problem = $state(start?.problem ?? "");
  let answer = $state(start?.answer ?? "");
  let confidence = $state<Rating | null>(start?.confidence ?? null);
  let topic = $state(start?.topic_id ?? "");
  let error = $state("");
  let busy = $state(false);
  let bookFocused = $state(false);
  const suggestions = $derived(bookFocused || book ? bookSuggestions(books, book) : []);
  const options = $derived([{ value: "", label: "No topic" }, ...topics.map((item) => ({ value: item.id, label: item.title, hint: strandLabel(item.strand) }))]);
  const ready = $derived(!!book.trim() && !!problem.trim() && (!asks || confidence !== null));

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !ready) return;
    const fields = { book: book.trim(), section: section.trim(), problem: problem.trim(), answer: answer.trim(), confidence: confidence ?? 3, topic_id: topic };
    error = entryProblem(fields);
    if (error) return;
    busy = true;
    try {
      await onsave(fields);
      if (!start) [book, section, problem, answer, confidence, topic] = ["", "", "", "", null, ""];
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<form class="book-form" aria-label={label} onsubmit={save}>
  <label>Book<input bind:value={book} autocomplete="off" spellcheck="false" maxlength="120"
      onfocus={() => (bookFocused = true)} onblur={() => setTimeout(() => (bookFocused = false), 150)} /></label>
  {#if suggestions.length}
    <div class="suggest" role="group" aria-label="Books you've logged">
      {#each suggestions as name (name)}<button type="button" onclick={() => (book = name)}>{name}</button>{/each}
    </div>
  {/if}
  <div class="pair">
    <label>Section<input bind:value={section} autocomplete="off" maxlength="60" /></label>
    <label>Problem<input bind:value={problem} autocomplete="off" maxlength="40" /></label>
  </div>
  <label>My answer<input bind:value={answer} autocomplete="off" spellcheck="false" maxlength="200" /></label>
  {#if asks}
    <div class="field">
      <span id={`${uid}-confidence`}>How sure were you?</span>
      <div class="confidence" role="radiogroup" aria-labelledby={`${uid}-confidence`}>
        {#each CONFIDENCE as item (item.n)}<button type="button" class="choice" role="radio" aria-checked={confidence === item.n} onclick={() => (confidence = item.n)}>{item.label}</button>{/each}
      </div>
    </div>
  {/if}
  <div class="field">
    <span>Topic</span>
    <Select kind="search" label="Topic" {options} value={topic} placeholder="No topic" onchange={(value) => (topic = value)} />
  </div>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  <footer>
    {#if oncancel}<button type="button" class="button" onclick={oncancel}>Cancel</button>{/if}
    <button type="submit" class="button primary" disabled={busy || !ready}>{saveLabel}</button>
  </footer>
</form>

<style>
  .book-form {
    display: grid;
    gap: 14px;
  }
  label,
  .field {
    display: grid;
    gap: 6px;
    min-width: 0;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  input {
    width: 100%;
    min-width: 0;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .suggest {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    margin-top: -8px;
  }
  .suggest button {
    max-width: 100%;
    min-height: var(--control-h);
    padding: 0;
    overflow: hidden;
    background: none;
    color: var(--accent);
    font-size: var(--fs-label);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .confidence {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .confidence button {
    height: 34px;
    overflow: hidden;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
    background: none;
    font-size: var(--fs-control);
  }
  .confidence button[aria-checked="true"] {
    border-color: var(--muted);
  }
  p {
    margin: 0;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
