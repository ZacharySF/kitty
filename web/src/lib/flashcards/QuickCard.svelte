<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api } from "../api";
  import Select from "../ui/Select.svelte";
  import { deckPath } from "./decks";
  import {
    DUPLICATE_WARNING, addCard, checkCard, loadFronts, normalizeFront, preselectDeck, rememberedDeck,
    type DeckOption, type TypeOption,
  } from "./newCard";

  /**
   * New card, over whatever page is open: from Flashcards' button or N there, and from Ctrl K anywhere. Enter saves and
   * readies the next card, Shift Enter breaks the line, Escape closes. `deck` is the deck in view; without one the
   * last-used deck is chosen.
   */
  let { deck = null, onclose }: { deck?: number | null; onclose: () => void } = $props();

  let dialog: HTMLDialogElement;
  let frontField = $state<HTMLTextAreaElement>();
  let backField = $state<HTMLTextAreaElement>();
  let decks = $state<DeckOption[]>([]);
  let types = $state<TypeOption[]>([]);
  let deckId = $state(0);
  let front = $state("");
  let back = $state("");
  let fronts = $state<string[]>([]);
  let problem = $state("");
  let added = $state("");
  let confirmed = $state("");
  let busy = $state(false);
  const live = $derived(checkCard({ front, back }, fronts));
  const deckName = $derived(decks.find((item) => item.id === deckId)?.name ?? "");

  onMount(() => {
    dialog.showModal();
    frontField?.focus();
    void (async () => {
      try {
        const overview = await api<{ decks: DeckOption[]; types: TypeOption[] }>("/flashcards");
        decks = overview.decks;
        types = overview.types;
        deckId = preselectDeck(decks, deck, rememberedDeck());
        if (!deckId) problem = "Create a deck in Flashcards before adding cards.";
      } catch (cause) { problem = (cause as Error).message; }
    })();
  });
  $effect(() => {
    const id = deckId;
    let current = true;
    fronts = [];
    loadFronts(api, id).then((items) => { if (current) fronts = items; }, (cause) => { if (current) problem = cause.message; });
    return () => { current = false; };
  });

  async function save() {
    if (busy) return;
    busy = true;
    problem = "";
    try {
      const draft = { front, back };
      const result = await addCard(api, { deckId, types, draft, fronts, allowDuplicate: confirmed === normalizeFront(front) });
      if (!result.saved) {
        if (result.check.problem) {
          problem = result.check.problem;
          (result.check.field === "back" ? backField : frontField)?.focus();
        } else confirmed = normalizeFront(front);
        return;
      }
      fronts = [...fronts, draft.front];
      added = `Added to ${deckName}.`;
      front = back = confirmed = "";
      window.dispatchEvent(new CustomEvent("kitty-flashcards-changed"));
      await tick();
      frontField?.focus();
    } catch (cause) {
      problem = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  function key(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.shiftKey || event.altKey || event.isComposing) return;
    event.preventDefault();
    // Enter in the front with no back yet moves on to the back, like Tab.
    if (!event.ctrlKey && !event.metaKey && event.target === frontField && !back.trim() && front.trim()) backField?.focus();
    else void save();
  }
  function edited() {
    problem = "";
    added = "";
  }
</script>

<dialog
  bind:this={dialog}
  class="quick-card"
  aria-label="Quick add card"
  oncancel={onclose}
  onclick={(event) => { if (event.target === dialog) onclose(); }}
>
  <!-- svelte-ignore a11y_no_static_element_interactions (Enter is handled for the fields inside) -->
  <div class="body" onkeydown={key}>
    <header>
      <h2>New card</h2>
      <Select label="Deck" kind="search" value={String(deckId)} disabled={busy || !decks.length}
        options={decks.filter((item) => !item.archived || item.id === deckId).map((item) => ({ value: String(item.id), label: deckPath(item.name) }))}
        onchange={(value) => { deckId = Number(value); confirmed = ""; edited(); }} />
    </header>
    <label>Front<textarea bind:this={frontField} bind:value={front} oninput={() => { confirmed = ""; edited(); }} rows="2"></textarea></label>
    <label>Back<textarea bind:this={backField} bind:value={back} oninput={edited} rows="2"></textarea></label>
    <footer>
      {#if problem}<p class="problem" role="alert">{problem}</p>
      {:else if live.duplicate}<p class="warning" role="status">{DUPLICATE_WARNING}</p>
      {:else if added}<p class="added" role="status">{added}</p>{:else}<p></p>{/if}
      <button type="button" class="button" onclick={onclose}>Done</button>
      <button type="button" class="button primary" disabled={busy || !deckId} onclick={save}>Add</button>
    </footer>
  </div>
</dialog>

<style>
  .quick-card {
    width: min(460px, calc(100vw - 24px));
    margin: 14vh auto auto;
  }
  .body {
    display: grid;
    gap: 14px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  header > :global(:last-child) {
    max-width: 240px;
  }
  h2 {
    margin: 0;
    font-size: var(--fs-title);
  }
  label {
    display: grid;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  textarea {
    width: 100%;
    min-height: 64px;
    font-size: var(--fs-heading);
    resize: vertical;
    field-sizing: content;
  }
  footer {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  footer p {
    flex: 1;
    margin: 0;
    font-size: var(--fs-label);
  }
  .problem {
    color: var(--error);
  }
  .warning {
    color: var(--warning);
  }
  .added {
    color: var(--success);
  }
</style>
