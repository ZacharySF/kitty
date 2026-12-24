<script lang="ts">
  import { untrack } from "svelte";
  import AIReview from "../AIReview.svelte";
  import { api } from "../api";
  import Select from "../ui/Select.svelte";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import { deckPath } from "./decks";
  import { type Draft, grounded, readDrafts } from "./drafts";
  import { basicType, preselectDeck, rememberedDeck } from "./newCard";
  import type { Overview } from "./types";

  /** Cards drafted by AI from a passage of notes. Each is saved only once you have checked it against its quote. */
  let { overview, text, pageId, deckId, demo, onchange }: {
    overview: Overview;
    /** The notes handed over from another page. */
    text: string;
    /** The note page they came from, kept as a tag. */
    pageId: string;
    deckId: number;
    demo: boolean;
    onchange: () => Promise<void>;
  } = $props();
  const pane = useWorkspaceContext();
  let source = $state(untrack(() => text));
  let deck = $state(untrack(() => preselectDeck(overview.decks, deckId, rememberedDeck())));
  let drafts = $state<Draft[]>([]);
  let raw = $state("");
  let error = $state("");
  let busy = $state(false);

  function receive(reply: string) {
    raw = reply;
    error = "";
    drafts = [];
    try { drafts = readDrafts(reply, source); }
    catch (cause) { error = (cause as Error).message; }
  }
  async function add(draft: Draft) {
    if (busy || draft.saved) return;
    error = "";
    const type = basicType(overview.types);
    if (!type) return void (error = "Create a Basic card type with Front and Back fields first.");
    if (!grounded(draft.quote, source)) return void (error = "The quote must be in your notes before the card can be added.");
    busy = true;
    try {
      await api("/flashcards/note", {
        deck_id: deck, type_id: type.id,
        fields: Object.fromEntries(type.fields.map((field) => [field, field === "Front" ? draft.front : field === "Back" ? `${draft.back}\n\nSource: ${draft.quote}` : ""])),
        tags: [...draft.tags, ...(pageId ? [`source-page:${pageId}`] : [])],
      });
      draft.saved = true;
      await onchange();
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
</script>

<section class="drafts" aria-label="Draft cards">
  <label>Notes<textarea bind:value={source} rows="9"></textarea></label>
  <AIReview purpose="flashcards" text={source} {demo} active={pane.active} onresult={receive} />
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if drafts.length}
    <div class="to"><span>Add to</span><Select label="Deck" kind="search" options={overview.decks.filter((item) => !item.archived).map((item) => ({ value: String(item.id), label: deckPath(item.name) }))} value={String(deck)} onchange={(next) => (deck = Number(next))} /></div>
    <ul>
      {#each drafts as draft, index (index)}
        <li>
          <label>Front<textarea bind:value={draft.front} rows="2" disabled={draft.saved}></textarea></label>
          <label>Back<textarea bind:value={draft.back} rows="2" disabled={draft.saved}></textarea></label>
          <label class="quote">Quote<textarea bind:value={draft.quote} rows="2" disabled={draft.saved}></textarea></label>
          <button type="button" class="button" disabled={busy || draft.saved || !deck} onclick={() => add(draft)}>{draft.saved ? "Added" : "Checked, add it"}</button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if raw && !drafts.length}<details><summary>The reply</summary><pre>{raw}</pre></details>{/if}
</section>

<style>
  .drafts {
    display: grid;
    gap: 18px;
    width: min(100%, 820px);
    margin: 0 auto;
  }
  label {
    display: grid;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  textarea {
    width: 100%;
    font-size: var(--fs-subheading);
    resize: vertical;
  }
  .to {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    padding: 18px 0;
    border-top: 1px solid var(--hairline);
  }
  .quote {
    grid-column: 1 / -1;
  }
  li button {
    justify-self: start;
  }
  p {
    margin: 0;
  }
  pre {
    font-size: var(--fs-label);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  @media (max-width: 600px) {
    li {
      grid-template-columns: 1fr;
    }
  }
</style>
