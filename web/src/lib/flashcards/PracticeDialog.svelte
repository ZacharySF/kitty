<script lang="ts">
  import Select from "../ui/Select.svelte";
  import Dialog from "./Dialog.svelte";
  import { deckPath } from "./decks";
  import type { Deck, Round } from "./types";

  /** Extra practice: any cards, in any order, without moving their schedule unless asked to. */
  let { decks, deckId, typing = $bindable(), onclose, onstart }: {
    decks: Deck[];
    deckId: number;
    typing: boolean;
    onclose: () => void;
    onstart: (round: Round) => void;
  } = $props();
  let deck = $state(String((() => deckId)()));
  let search = $state("");
  let counts = $state(false);

  function start() {
    onstart({ deck_id: Number(deck), mode: counts ? "regular" : "cram", search: search.trim(), study_id: null });
    onclose();
  }
</script>

<Dialog title="Practice" {onclose} onsubmit={start}>
  <Select label="Deck" kind="search" options={[{ value: "0", label: "All decks" }, ...decks.map((item) => ({ value: String(item.id), label: deckPath(item.name) }))]} bind:value={deck} />
  <label>Only cards with<input bind:value={search} placeholder="Any words, tag:name or is:leech" autocomplete="off" /></label>
  <label class="check"><input type="checkbox" bind:checked={typing} />Type the answer</label>
  <label class="check"><input type="checkbox" bind:checked={counts} />Only what is due, and count it as reviews</label>
  {#snippet actions()}<button type="submit" class="button primary">Start</button>{/snippet}
</Dialog>
