<script lang="ts">
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import { api } from "../api";
  import type { BookEntry, BookList, Id } from "./api";
  import BookForm, { type BookFields } from "./BookForm.svelte";
  import BookReview from "./BookReview.svelte";
  import type { Topic } from "./graph";
  import { dueIn, entryLabel } from "./review";

  /**
   * Problems you worked from your own books, reviewed on the same schedule; due ones first. Each is a reference (book,
   * section, number) with your answer; rika! never stores the book's text.
   */
  let { books, topics, error = "", onchange }: { books: BookList | null; topics: Topic[]; error?: string; onchange: () => Promise<void> } = $props();

  let open = $state<{ id: Id; what: "review" | "edit" | "delete" } | null>(null);
  let logging = $state(false);
  let failure = $state("");
  let busy = $state(false);
  const path = (id: Id) => `/math/books/${encodeURIComponent(String(id))}`;
  const opened = (entry: BookEntry, what: "review" | "edit" | "delete") => open?.id === entry.id && open.what === what;

  function toggle(entry: BookEntry, what: "review" | "edit" | "delete") {
    open = opened(entry, what) ? null : { id: entry.id, what };
    failure = "";
  }

  // Saved means the form can go at once; the list reloads behind it (its errors show above the list).
  async function add(fields: BookFields) {
    await api<BookEntry>("/math/books", {
      book: fields.book, problem: fields.problem, confidence: fields.confidence, section: fields.section, answer: fields.answer, topic_id: fields.topic_id || null,
    });
    logging = false;
    void onchange();
  }
  async function edit(entry: BookEntry, fields: BookFields) {
    await api<BookEntry>(path(entry.id), { book: fields.book, section: fields.section, problem: fields.problem, answer: fields.answer, topic_id: fields.topic_id || null });
    open = null;
    void onchange();
  }
  async function remove(entry: BookEntry) {
    if (busy) return;
    busy = true;
    try {
      await api(`${path(entry.id)}/delete`, {});
      open = null;
      await onchange();
    } catch (cause) {
      failure = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

{#if logging}<BookForm label="Log a book problem" saveLabel="Log it" books={books?.books ?? []} {topics} onsave={add} oncancel={() => (logging = false)} />
{:else}<button type="button" class="button" onclick={() => (logging = true)}>Log a problem</button>{/if}
{#if error || failure}<p class="error-banner" role="alert">{error || failure}</p>{/if}
{#if books?.problems.length}
  <ul aria-label="Logged book problems">
    {#each books.problems as entry (entry.id)}
      <li data-entry={String(entry.id)} data-due={entry.card.due || undefined}>
        <div class="row">
          <button type="button" class="what" aria-expanded={opened(entry, "review")} onclick={() => toggle(entry, "review")}>
            <span>{entryLabel(entry)}</span>
            <small class:due={entry.card.due}>{entry.card.due ? "Due" : `Next ${dueIn(entry.card.due_at, Date.now())}`}{entry.topic_title ? `, ${entry.topic_title}` : ""}</small>
          </button>
          <OverflowMenu label={`${entryLabel(entry)} actions`} items={[
            { label: "Edit", onselect: () => toggle(entry, "edit") },
            { label: "Delete…", danger: true, onselect: () => toggle(entry, "delete") },
          ]} />
        </div>
        {#if opened(entry, "review")}
          <BookReview {entry} compact onreviewed={() => { open = null; void onchange(); }} />
        {:else if opened(entry, "edit")}
          <BookForm label={`Edit ${entryLabel(entry)}`} saveLabel="Save" confidence={false} books={books.books} {topics}
            initial={{ book: entry.book, section: entry.section, problem: entry.problem, answer: entry.answer, topic_id: entry.topic_id ?? "" }}
            onsave={(fields) => edit(entry, fields)} oncancel={() => (open = null)} />
        {:else if opened(entry, "delete")}
          <div class="confirm" role="group" aria-label="Confirm delete">
            <span>Delete it and its reviews?</span>
            <button type="button" class="button" onclick={() => (open = null)}>Keep</button>
            <button type="button" class="button danger" disabled={busy} onclick={() => remove(entry)}>Delete</button>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .button:not(.confirm *) {
    justify-self: start;
  }
  p {
    margin: 0;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 4px 0;
    border-top: 1px solid var(--hairline);
  }
  li:has(.row + *) {
    padding-bottom: 16px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .what {
    display: grid;
    flex: 1;
    gap: 2px;
    min-width: 0;
    padding: 8px 0;
    background: none;
    text-align: left;
  }
  .what span {
    overflow-wrap: anywhere;
    font-size: var(--fs-subheading);
  }
  small {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  small.due {
    color: var(--warning);
  }
  .confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-size: var(--fs-control);
  }
  .confirm span {
    flex: 1;
  }
  .danger {
    color: var(--error);
  }
</style>
