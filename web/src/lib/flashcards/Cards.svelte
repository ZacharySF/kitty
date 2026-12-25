<script lang="ts">
  import { api } from "../api";
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import { mathInline } from "../math/tex";
  import Select from "../ui/Select.svelte";
  import CardDetail from "./CardDetail.svelte";
  import { cardStatus, deckPath, plain } from "./decks";
  import NoteEditor from "./NoteEditor.svelte";
  import type { Note, Overview, Reference } from "./types";

  /** Cards as rows, of one deck or all of them; the open one stands at the right, where it is also edited. */
  let { overview, deckId, filterable, revision, search = $bindable(), composing = $bindable(), onfilter, onchange, onadd, onreference }: {
    overview: Overview;
    /** 0 is every deck. */
    deckId: number;
    /** Whether the deck can be picked here (an open deck is already named in the header). */
    filterable: boolean;
    revision: number;
    search: string;
    /** A new note of any card type is being written. */
    composing: boolean;
    onfilter: (id: number) => void;
    onchange: () => Promise<void>;
    onadd: () => void;
    onreference: (reference: Reference) => void;
  } = $props();
  const PAGE = 50;

  let notes = $state<Note[] | null>(null);
  let total = $state(0);
  let offset = $state(0);
  let selected = $state(0);
  /** The note being edited, as it was when its editor opened: a search that leaves it out does not close it. */
  let edited = $state.raw<Note | null>(null);
  /** Something typed in the editor is not saved yet. */
  let dirty = $state(false);
  let busy = $state(false);
  let error = $state("");
  let request = 0;
  let wanted = "";
  const rows = $derived((notes ?? []).flatMap((note) => note.cards.map((card) => ({ note, card, status: cardStatus(card) }))));
  const open = $derived(rows.find((row) => row.card.id === selected));
  const decks = $derived([{ value: "0", label: "All decks" }, ...overview.decks.map((deck) => ({ value: String(deck.id), label: deckPath(deck.name) }))]);

  // Typing searches after a pause; another deck, page or a change to the cards shows at once.
  $effect(() => {
    void revision;
    const query = new URLSearchParams({ search, offset: String(offset), limit: String(PAGE) });
    if (deckId) query.set("deck_id", String(deckId));
    const typing = wanted !== search && notes !== null;
    wanted = search;
    const timer = setTimeout(() => void load(query), typing ? 180 : 0);
    return () => clearTimeout(timer);
  });
  async function load(query: URLSearchParams) {
    const current = ++request;
    try {
      const found = await api<{ notes: Note[]; total: number }>(`/flashcards/browser?${query}`);
      if (current !== request) return;
      notes = found.notes;
      total = found.total;
      error = "";
    } catch (cause) { if (current === request) error = (cause as Error).message; }
  }

  export const hasUnsavedChanges = () => dirty;
  function closeEditor() {
    edited = null;
    composing = dirty = false;
  }
  function show(id: number) {
    if (dirty && !confirm("Leave this card without saving it?")) return;
    closeEditor();
    selected = id;
  }
  async function act(id: number, revisionSeen: number, action: string, value: boolean, takes = 1) {
    if (busy || (action === "delete" && !confirm(takes > 1 ? `Delete the ${takes} cards made from this note, and their reviews?` : "Delete this card and its reviews?"))) return;
    busy = true;
    try {
      await api("/flashcards/action", { id, revision: revisionSeen, action, value });
      await onchange();
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  function keydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || !(event.target as Element).closest("[data-cards]") || (event.target as Element).closest("input, textarea")) return;
    if (!open && !edited && !composing) return;
    event.preventDefault();
    show(0);
  }
</script>

<svelte:window onkeydown={keydown} />
<section class="cards page-fill" aria-label="Cards" data-cards>
  <div class="page-bar">
    <label class="search-field" title="tag:name, deck:name and is:due, is:new, is:leech, is:suspended or is:archived narrow it further" data-focus-box><Icon name="search" size={15} /><input type="search" aria-label="Search cards" placeholder="Search cards" bind:value={search} oninput={() => (offset = 0)} /></label>
    {#if filterable}<span class="deck"><Select kind="search" label="Deck" options={decks} value={String(deckId)} onchange={(next) => { offset = 0; onfilter(Number(next)); }} /></span>{/if}
  </div>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  <div class="body" class:split={open || edited || composing}>
    <div class="page-scroll">
      {#if rows.length}
        <ul class="row-list" aria-label="Cards">
          {#each rows as { note, card, status } (card.id)}
            {@const [front = "", back = ""] = Object.values(note.fields)}
            <li class:archived={note.archived}>
              <button type="button" class="choice" aria-current={card.id === selected ? "true" : undefined} onclick={() => show(card.id === selected ? 0 : card.id)}>
                <i style:background={status.tone}></i>
                <span class="front">{@html mathInline(plain(front) || "Empty")}{#if note.cards.length > 1}<small>{card.ordinal + 1}</small>{/if}</span>
                <span class="back">{@html mathInline(plain(back))}</span>
                <span class="status">{note.archived ? "Archived" : status.label}</span>
              </button>
            </li>
          {/each}
        </ul>
        {#if total > PAGE}
          <div class="pager">
            <button type="button" class="button" disabled={!offset} onclick={() => (offset = Math.max(0, offset - PAGE))}>Previous</button>
            <span>{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
            <button type="button" class="button" disabled={offset + PAGE >= total} onclick={() => (offset += PAGE)}>Next</button>
          </div>
        {/if}
      {:else if notes && !composing}
        <EmptyState title={search ? "No cards match" : "No cards yet"}>
          {#snippet actions()}
            {#if search}<button type="button" class="button" onclick={() => (search = "")}>Clear search</button>
            {:else}<button type="button" class="button" onclick={onadd}>New card</button>{/if}
          {/snippet}
        </EmptyState>
      {/if}
    </div>
    {#if composing || edited}
      {@const note = composing ? null : edited}
      <div class="side editor">
        {#key note?.id}
          <NoteEditor bind:dirty {note} {deckId} {overview} {onreference} oncancel={closeEditor}
            onsaved={async () => { closeEditor(); await onchange(); }} />
        {/key}
      </div>
    {:else if open}
      <div class="side">
        <CardDetail cardId={open.card.id} note={open.note} {revision} {busy} onedit={() => (edited = open.note)} onclose={() => show(0)}
          onaction={(card, action, value) => void act(card.id, card.revision, action, value)}
          onnote={(action, value) => void act(open.note.id, open.note.revision, action, value, open.note.cards.length)} />
      </div>
    {/if}
  </div>
</section>

<style>
  .cards {
    min-width: 0;
    min-height: 0;
  }
  .search-field {
    max-width: 420px;
  }
  .deck {
    margin-left: auto;
    max-width: 260px;
  }
  .error-banner {
    flex: none;
    margin: 12px var(--page-x) 0;
  }
  .body {
    display: grid;
    flex: 1;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    min-height: 0;
  }
  .body.split {
    grid-template-columns: minmax(0, 1fr) minmax(360px, 34%);
  }
  .side {
    min-width: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    border-left: 1px solid var(--hairline);
  }
  .side.editor {
    padding: 16px 20px 24px;
  }
  .row-list > li {
    padding: 0;
  }
  li button {
    display: grid;
    grid-template-columns: 6px minmax(0, 1fr) minmax(0, 1fr) 84px;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 46px;
    padding: 6px var(--page-x);
    background: none;
    font-size: var(--fs-subheading);
    text-align: left;
  }
  .split li button {
    grid-template-columns: 6px minmax(0, 1fr) 84px;
  }
  .split .back {
    display: none;
  }
  li button:focus-visible {
    outline-offset: -2px;
  }
  .archived {
    opacity: 0.6;
  }
  i {
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
  }
  .front,
  .back {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .front small {
    margin-left: 8px;
    color: var(--subtle);
    font-size: var(--fs-chrome);
  }
  .back,
  .status {
    color: var(--muted);
  }
  /* A formula of its own line on the card runs in with the rest here. */
  li :global(:is(.katex-display, .katex-display > .katex)) {
    display: inline;
    margin: 0;
  }
  .status {
    font-size: var(--fs-label);
    text-align: right;
  }
  .pager {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 16px;
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 760px) {
    .search-field {
      min-width: 0;
    }
    .deck {
      max-width: 46%;
    }
    .body.split {
      grid-template-columns: minmax(0, 1fr);
    }
    .split > .page-scroll {
      display: none;
    }
    .side {
      border-left: 0;
    }
    li button,
    .split li button {
      grid-template-columns: 6px minmax(0, 1fr) auto;
      padding-inline: 14px;
    }
    .front {
      white-space: normal;
    }
    .back {
      display: none;
    }
  }
</style>
