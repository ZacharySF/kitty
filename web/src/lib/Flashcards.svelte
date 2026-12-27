<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import EmptyState from "./EmptyState.svelte";
  import Cards from "./flashcards/Cards.svelte";
  import DeckDialog from "./flashcards/DeckDialog.svelte";
  import Decks from "./flashcards/Decks.svelte";
  import { deckChain, deckLeaf, deckPath } from "./flashcards/decks";
  import Drafts from "./flashcards/Drafts.svelte";
  import HistoryDialog from "./flashcards/HistoryDialog.svelte";
  import { rememberDeck } from "./flashcards/newCard";
  import PracticeDialog from "./flashcards/PracticeDialog.svelte";
  import ReviewRound from "./flashcards/ReviewRound.svelte";
  import MemoryStats from "./flashcards/stats/MemoryStats.svelte";
  import TransferDialog from "./flashcards/TransferDialog.svelte";
  import TypesDialog from "./flashcards/TypesDialog.svelte";
  import { activeModules } from "./modules.svelte";
  import type { Deck, Overview, Reference, Round } from "./flashcards/types";
  import Icon from "./Icon.svelte";
  import PageActions from "./PageActions.svelte";
  import { focusContext } from "./panelFullscreen";
  import { useFocus } from "./rika/focus.svelte";
  import type { OverflowItem } from "./ui/OverflowMenu.svelte";
  import Select from "./ui/Select.svelte";
  import { usePageMenu, usePageTabs, useWorkspaceContext, type Crumb } from "./workspaceContext.svelte";

  /**
   * Flashcards: decks as cards, every card as a row, and three charts. A round of review and AI drafts open over the
   * tab they were started from; everything rarer is a dialog behind ⋯.
   */
  let { revision = 0, demo = false }: { revision?: number; demo?: boolean } = $props();
  const pane = useWorkspaceContext();
  const TABS = [{ id: "decks", label: "Decks" }, { id: "cards", label: "Cards" }, { id: "stats", label: "Stats" }] as const;
  type Tab = (typeof TABS)[number]["id"];
  type Dialog = { is: "deck"; deck: Deck | null } | { is: "import" | "export" | "types" | "history" | "practice" };
  const PRACTICE_KEY = "kitty-flashcards-practice";

  let overview = $state<Overview | null>(null);
  /** Bumped after every load, so what is on screen follows. */
  let loads = $state(0);
  let error = $state("");
  let message = $state("");
  let busy = $state(false);
  let tab = $state<Tab>("decks");
  /** The deck opened from Decks, and the one Cards and Stats are narrowed to; 0 is none. */
  let opened = $state(0);
  let filter = $state(0);
  let search = $state("");
  let composing = $state(false);
  let list = $state<{ hasUnsavedChanges: () => boolean }>();
  let round = $state<Round | null>(null);
  let drafting = $state<{ text: string; pageId: string } | null>(null);
  let typing = $state(false);
  let dialog = $state<Dialog | null>(null);
  let showArchived = $state(false);
  /** The last practice round, whose queue the server keeps. */
  let resumable = $state<Round | null>(null);

  const decks = $derived(overview?.decks ?? []);
  const scope = $derived(tab === "decks" ? opened : filter);
  const deck = $derived(decks.find((item) => item.id === scope));
  const canAdd = $derived(decks.some((item) => !item.archived));
  const due = $derived(deck ? deck.due + deck.new : (overview?.stats.due ?? 0) + (overview?.stats.new ?? 0));
  const shown = $derived(decks.filter((item) => showArchived || !item.archived));
  /** Nothing made yet but the deck rika! starts with. */
  const bare = $derived(!!overview && !overview.stats.total && decks.length <= 1);
  const listing = $derived(tab === "cards" || (tab === "decks" && opened > 0));

  useFocus(() => deck ? { kind: "deck", id: deck.id, title: deck.name, detail: `${deck.due} due · ${deck.new} new` } : null);

  usePageTabs(() => ({ label: "Flashcards", items: TABS, current: tab, select: (id) => { if (!mayLeaveCard()) return; tab = id as Tab; opened = 0; composing = false; } }));
  $effect(() => {
    const path: Crumb[] = tab === "decks" ? deckChain(decks, opened).map((item) => ({ label: deckLeaf(item.name), onclick: () => { leave(); openDeck(item.id); } })) : [];
    if (round) path.push({ label: round.mode === "cram" ? "Practice" : "Review" });
    if (drafting) path.push({ label: "Draft cards" });
    if (!path.length) return;
    pane.setTrail("flashcards", path, () => { leave(); opened = 0; });
    return () => pane.clearTrail("flashcards");
  });
  usePageMenu(() => {
    const type: OverflowItem = { label: "Type the answer", checked: typing, onselect: () => (typing = !typing) };
    if (round) return [type];
    if (!overview || drafting) return [];
    const here = tab === "decks" ? deck : undefined;
    return [
      ...(here ? [
        { label: "Deck settings…", onselect: () => (dialog = { is: "deck", deck: here }) },
        { label: here.archived ? "Restore deck" : "Archive deck", onselect: () => void archive(here) },
        { separator: true },
      ] as OverflowItem[] : []),
      { label: "New deck…", onselect: () => (dialog = { is: "deck", deck: null }) },
      { label: "Cloze or custom card", disabled: !canAdd, onselect: compose },
      // The routes that ask a model belong to Workspace.
      ...(activeModules.enabled.includes("workspace") ? [{ label: "Draft cards with AI", disabled: !canAdd, onselect: () => (drafting = { text: "", pageId: "" }) }] : []),
      { separator: true },
      { label: "Practice…", disabled: !overview.stats.total, onselect: () => (dialog = { is: "practice" }) },
      ...(resumable ? [{ label: "Resume practice", onselect: () => start(resumable!) }] : []),
      { label: "Review history", onselect: () => (dialog = { is: "history" }) },
      { separator: true },
      { label: "Import…", onselect: () => (dialog = { is: "import" }) },
      { label: "Export…", onselect: () => (dialog = { is: "export" }) },
      { label: "Card types…", onselect: () => (dialog = { is: "types" }) },
      ...(decks.some((item) => item.archived) ? [{ label: "Show archived decks", checked: showArchived, onselect: () => (showArchived = !showArchived) }] : []),
    ];
  });

  async function load() {
    try {
      overview = await api<Overview>("/flashcards");
      loads += 1;
      if (opened && !decks.some((item) => item.id === opened)) opened = 0;
      if (filter && !decks.some((item) => item.id === filter)) filter = 0;
    } catch (cause) { error = (cause as Error).message; }
  }
  $effect(() => {
    void revision;
    void load();
  });
  // New cards go to the deck last looked at.
  $effect(() => { if (pane.active && scope) rememberDeck(scope); });

  export const hasUnsavedChanges = () => list?.hasUnsavedChanges() ?? false;
  const mayLeaveCard = () => !hasUnsavedChanges() || confirm("Leave this card without saving it?");
  function leave() {
    round = drafting = null;
    message = "";
  }
  function openDeck(id: number) {
    tab = "decks";
    opened = id;
    search = "";
    composing = false;
  }
  /** One note's cards, among every deck's. */
  function openNote(id: number) {
    leave();
    dialog = null;
    tab = "cards";
    opened = filter = 0;
    composing = false;
    search = `nid:${id}`;
  }
  function openReference(reference: Reference) {
    if (reference.kind === "flashcard_note") openNote(Number(reference.id));
  }
  function start(next: Round) {
    leave();
    error = "";
    round = next;
  }
  const review = (id: number) => start({ deck_id: id, mode: "regular", search: "", study_id: null });
  function compose() {
    if (!mayLeaveCard()) return;
    if (!listing) tab = "cards";
    composing = true;
  }
  /** The New card dialog (also N, and Ctrl K from anywhere), with the deck in view chosen. */
  function addCard() {
    window.dispatchEvent(new CustomEvent("kitty-quick-card", { detail: { deck_id: scope || null } }));
  }
  async function archive(item: Deck) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await api("/flashcards/deck", { id: item.id, revision: item.revision, name: item.name, settings: item.settings, archived: !item.archived });
      if (!item.archived) opened = 0;
      await load();
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  /** Keeps an unfinished practice round so it can go on after a reload of the page. */
  function keepPractice(study_id: string) {
    if (!round) return;
    resumable = { ...round, study_id };
    try { sessionStorage.setItem(PRACTICE_KEY, JSON.stringify(resumable)); } catch { /* It lasts as long as this page. */ }
  }

  function draftFrom(event: Event) {
    if (!pane.active) return;
    const { text, page_id } = (event as CustomEvent<{ text: string; page_id?: string }>).detail;
    leave();
    drafting = { text, pageId: page_id ?? "" };
  }
  /** What another page asked for before this one was open. */
  $effect(() => {
    if (!pane.active) return;
    try {
      const note = sessionStorage.getItem("kitty.flashcards.open-note");
      sessionStorage.removeItem("kitty.flashcards.open-note");
      if (note && /^\d+$/.test(note)) openNote(Number(note));
      const text = sessionStorage.getItem("kitty.flashcards.import-text");
      sessionStorage.removeItem("kitty.flashcards.import-text");
      if (text) drafting = { text, pageId: "" };
    } catch { /* Without storage, pages can still hand over through their events. */ }
  });
  onMount(() => {
    window.addEventListener("kitty-card-text", draftFrom);
    window.addEventListener("kitty-flashcards-changed", load);
    try {
      const saved = JSON.parse(sessionStorage.getItem(PRACTICE_KEY) || "null");
      if (saved && typeof saved.study_id === "string" && typeof saved.deck_id === "number" && typeof saved.search === "string" && saved.mode === "cram") resumable = saved;
    } catch { /* Nothing to go on with. */ }
    return () => {
      window.removeEventListener("kitty-card-text", draftFrom);
      window.removeEventListener("kitty-flashcards-changed", load);
    };
  });

  function keydown(event: KeyboardEvent) {
    if (!pane.active || event.ctrlKey || event.altKey || event.metaKey || event.repeat || event.defaultPrevented) return;
    if (event.key.toLowerCase() !== "n" || !canAdd || focusContext(event.target) !== "other" || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    addCard();
  }
</script>

<svelte:window onkeydown={keydown} />
{#if !round && !drafting}
  <PageActions>
    <button type="button" class="button add" title="New card · N" aria-label="New card" disabled={!canAdd} onclick={addCard}><Icon name="plus" size={15} /><span>New card</span></button>
    <button type="button" class="button primary" disabled={!due} onclick={() => review(scope)}>Review{due ? ` ${due}` : ""}</button>
  </PageActions>
{/if}

<section class="flashcards" aria-label="Flashcards" data-fills-window>
  {#if error || message}
    <p class={error ? "error-banner" : "said"} role={error ? "alert" : "status"}>{error || message}
      <button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (error = message = "")}><Icon name="close" size={14} /></button></p>
  {/if}
  {#if overview}
    {#if round}
      {#key round}
        <ReviewRound {round} {overview} bind:typing onchange={load} onstudy={keepPractice} onreference={openReference} onleave={leave} />
      {/key}
    {:else if drafting}
      <div class="scroll">
        {#key drafting}<Drafts {overview} text={drafting.text} pageId={drafting.pageId} deckId={scope} {demo} onchange={load} />{/key}
      </div>
    {:else if listing}
      <Cards bind:this={list} {overview} deckId={scope} filterable={tab === "cards"} revision={loads} bind:search bind:composing onfilter={(id) => (filter = id)} onchange={load} onadd={addCard} onreference={openReference} />
    {:else if tab === "stats"}
      <div class="scroll">
        <div class="narrow"><Select kind="search" label="Deck" options={[{ value: "0", label: "All decks" }, ...decks.map((item) => ({ value: String(item.id), label: deckPath(item.name) }))]}
          value={String(filter)} onchange={(next) => (filter = Number(next))} /></div>
        <MemoryStats deckId={filter} revision={loads} />
      </div>
    {:else}
      <div class="scroll">
        {#if bare}
          <EmptyState title="No cards yet">
            {#snippet actions()}<button type="button" class="button" onclick={() => (dialog = { is: "deck", deck: null })}>New deck</button>{/snippet}
          </EmptyState>
        {:else}
          <Decks decks={shown} revision={loads} {busy} onopen={(item) => openDeck(item.id)} onreview={(item) => review(item.id)}
            onsettings={(item) => (dialog = { is: "deck", deck: item })} onarchive={(item) => void archive(item)} />
        {/if}
      </div>
    {/if}
  {/if}
</section>

{#if dialog && overview}
  {@const close = () => (dialog = null)}
  {#if dialog.is === "deck"}
    <DeckDialog deck={dialog.deck} onclose={close} onsaved={async (id) => { const made = dialog?.is === "deck" && !dialog.deck; await load(); if (made) openDeck(id); }} />
  {:else if dialog.is === "import" || dialog.is === "export"}
    <TransferDialog kind={dialog.is} {overview} deckId={scope} onclose={close} onimported={async (said) => { message = said; await load(); }} />
  {:else if dialog.is === "types"}
    <TypesDialog types={overview.types} onclose={close} onsaved={load} />
  {:else if dialog.is === "history"}
    <HistoryDialog onclose={close} onopen={openNote} onundone={load} />
  {:else}
    <PracticeDialog {decks} deckId={scope} bind:typing onclose={close} onstart={start} />
  {/if}
{/if}

<style>
  .flashcards {
    display: grid;
    grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
  }
  /* The view is always the second row, whether or not something is said above it. */
  .flashcards > :global(:last-child) {
    grid-row: 2;
    min-height: 0;
  }
  .flashcards > p {
    grid-row: 1;
    margin: 12px var(--page-x) 0;
  }
  .said {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .scroll {
    padding: 20px max(var(--page-x), calc((100% - 1440px) / 2)) 32px;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .narrow {
    display: flex;
    max-width: 260px;
    margin-bottom: 14px;
  }
  @media (max-width: 760px) {
    .scroll {
      padding: 14px 14px 24px;
    }
    .add span {
      display: none;
    }
    .add {
      width: var(--control-h);
      padding: 0;
    }
  }
</style>
