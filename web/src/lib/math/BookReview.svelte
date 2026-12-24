<script lang="ts">
  import { api } from "../api";
  import type { BookEntry, Rating } from "./api";
  import Ratings from "./Ratings.svelte";
  import { dueIn, entryLabel, entryProblem } from "./review";

  /**
   * Review one of your own books' problems: rika! holds only the reference and your
   * answer, so you rework it from the book, optionally update the answer, and rate it.
   */
  let {
    entry,
    compact = false,
    nextLabel = "Next",
    onreviewed,
    onnext,
    oncancel,
  }: {
    entry: BookEntry;
    /** The copy inside the Books panel's row: no name of its own, no 1–4 keys. */
    compact?: boolean;
    nextLabel?: string;
    onreviewed?: (entry: BookEntry) => void;
    onnext?: () => void;
    oncancel?: () => void;
  } = $props();

  let answer = $state("");
  let busy = $state(false);
  let error = $state("");
  let done = $state<BookEntry | null>(null);

  async function rate(rating: Rating) {
    if (busy || done) return;
    const changed = answer.trim() && answer.trim() !== entry.answer ? answer.trim() : undefined;
    const problem = changed ? entryProblem({ ...entry, answer: changed }) : "";
    if (problem) return void (error = problem);
    busy = true;
    error = "";
    try {
      done = await api<BookEntry>(`/math/books/${encodeURIComponent(String(entry.id))}/ratings`, changed === undefined ? { rating } : { rating, answer: changed });
      onreviewed?.(done);
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="review" class:compact data-book-review={String(entry.id)}>
  {#if !compact}
    {#if entry.topic_title}<p>{entry.topic_title}</p>{/if}
    <h2>{entryLabel(entry)}</h2>
  {/if}
  <p data-previous>{#if entry.answer}Last time you got <b>{entry.answer}</b>{:else}No answer from last time{/if}</p>
  {#if done}
    <p data-next-review>Next review {dueIn(done.card.due_at, Date.now())}</p>
    {#if onnext}<button type="button" class="button primary page-action" onclick={onnext}>{nextLabel}</button>{/if}
  {:else}
    <label>New answer<input bind:value={answer} autocomplete="off" spellcheck="false" maxlength="200" /></label>
    <Ratings keys={!compact} {busy} onrate={rate} />
    {#if oncancel}<button type="button" class="text-button" onclick={oncancel}>Cancel</button>{/if}
  {/if}
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
</div>

<style>
  .review {
    display: grid;
    justify-items: center;
    gap: 14px;
    width: min(100%, 520px);
    text-align: center;
  }
  h2 {
    margin: 0;
    font-size: calc(var(--fs-title) * 1.35);
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  b {
    color: var(--ink);
    font-weight: 600;
  }
  label {
    display: grid;
    gap: 6px;
    width: min(100%, 320px);
    margin: 10px 0;
    color: var(--muted);
    font-size: var(--fs-label);
    text-align: left;
  }
  .compact {
    justify-items: stretch;
    width: 100%;
    text-align: left;
  }
  .compact label {
    width: 100%;
    margin: 0;
  }
  .compact .text-button {
    justify-self: start;
  }
</style>
