<script lang="ts">
  import { api } from "../../api";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** How many cards wait, in which decks. */
  let { card, rows, revision, onview }: CardProps = $props();
  type Deck = { id: number; name: string; parent_id: number | null; archived: number; due: number; new: number };
  let answer = $state<{ stats: { due: number; new: number }; decks: Deck[] } | null>(null);
  let error = $state("");
  $effect(() => {
    void revision;
    api<NonNullable<typeof answer>>("/flashcards").then((next) => { answer = next; error = ""; }, (cause) => (error = (cause as Error).message));
  });
  const waiting = $derived(answer ? answer.stats.due + answer.stats.new : 0);
  const decks = $derived((answer?.decks ?? []).filter((deck) => !deck.archived && deck.parent_id === null && deck.due + deck.new).sort((a, b) => b.due + b.new - a.due - a.new));
</script>

<HomeCard {card} {error} onopen={() => onview("flashcards")}>
  {#if answer}
    {#if waiting}
      <p><span class="figure">{waiting}</span> <small>to review</small></p>
      <ul>{#each decks.slice(0, Math.max(0, rows - 3)) as deck (deck.id)}<li><span class="name">{deck.name}</span><small>{deck.due + deck.new}</small></li>{/each}</ul>
      <div class="foot"><button class="button" onclick={() => onview("flashcards")}>Review</button></div>
    {:else}<p class="muted">{answer.decks.length ? "All caught up." : "No decks yet."}</p>
      {#if !answer.decks.length}<div class="foot"><button class="button" onclick={() => window.dispatchEvent(new CustomEvent("kitty-quick-card"))}>Add a card</button></div>{/if}{/if}
  {/if}
</HomeCard>
