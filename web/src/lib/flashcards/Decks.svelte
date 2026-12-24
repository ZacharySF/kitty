<script lang="ts">
  import { api } from "../api";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import { deckLeaf, deckPath, deckTones, known } from "./decks";
  import type { Deck } from "./types";
  import type { MemoryStats } from "./stats/types";

  /** The decks as cards: a band in each one's colours, what is due today, and how much of it is learned. */
  let { decks, revision, busy = false, onopen, onreview, onsettings, onarchive }: {
    decks: Deck[];
    /** Bumped when cards changed. */
    revision: number;
    busy?: boolean;
    onopen: (deck: Deck) => void;
    onreview: (deck: Deck) => void;
    onsettings: (deck: Deck) => void;
    onarchive: (deck: Deck) => void;
  } = $props();

  let learned = $state<Record<number, { known: number; total: number }>>({});
  /** The deck rika! starts with is only worth a card once it holds one. */
  const drawn = $derived(decks.filter((deck) => deck.name !== "Default" || decks.length === 1 || deck.due + deck.new || learned[deck.id]?.total));
  $effect(() => {
    void revision;
    let current = true;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    for (const { id } of decks)
      void api<MemoryStats>(`/flashcards/stats?${new URLSearchParams({ deck_id: String(id), timezone })}`)
        .then((stats) => { if (current) learned[id] = known(stats.maturity); }, () => { /* The card keeps its name and what is due. */ });
    return () => { current = false; };
  });
</script>

<ul class="decks" aria-label="Decks">
  {#each drawn as deck (deck.id)}
    {@const [tone, tone2] = deckTones(deck.id)}
    {@const today = deck.due + deck.new}
    {@const cards = learned[deck.id]}
    {@const above = deck.name.split("::").slice(0, -1).join("::")}
    <li class="deck" class:archived={!!deck.archived} style:--tone={tone} style:--tone-2={tone2}>
      <div class="band" aria-hidden="true"></div>
      <button type="button" class="open" aria-label={`${deckPath(deck.name)}, ${today} due`} onclick={() => onopen(deck)}>
        <span class="name" title={deckPath(deck.name)}>{deckLeaf(deck.name)}</span>
        <span class="above">{deck.archived ? "Archived" : above ? deckPath(above) : ""}</span>
        <span class="due" class:some={today > 0}>{today ? `${today} due` : cards?.total === 0 ? "Empty" : "Nothing due"}</span>
        <span class="known">{cards?.total ? `${cards.known} of ${cards.total} known` : ""}</span>
        <span class="meter" style:--share={cards?.total ? cards.known / cards.total : 0}><i></i></span>
      </button>
      <span class="more"><OverflowMenu label={`${deck.name} actions`} items={[
        { label: "Review", disabled: !today || !!deck.archived, onselect: () => onreview(deck) },
        { label: "Settings…", onselect: () => onsettings(deck) },
        { label: deck.archived ? "Restore" : "Archive", disabled: busy, onselect: () => onarchive(deck) },
      ]} /></span>
    </li>
  {/each}
</ul>

<style>
  .decks {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(290px, 100%), 1fr));
    gap: var(--gap);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .deck {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
    transition: border-color var(--motion-ms, 140ms) ease;
  }
  .deck:is(:hover, :focus-within) {
    border-color: color-mix(in srgb, var(--ink) 30%, transparent);
  }
  .band {
    flex: none;
    height: 34px;
  }
  .archived {
    opacity: 0.6;
  }
  .open {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 2px 12px;
    padding: 14px 16px 16px;
    background: none;
    text-align: left;
  }
  .open:focus-visible {
    outline-offset: -3px;
  }
  .name {
    grid-column: 1 / -1;
    padding-right: 34px;
    overflow: hidden;
    font: 600 var(--fs-title) / 1.3 var(--font-ui);
    letter-spacing: -0.01em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .above {
    grid-column: 1 / -1;
    min-height: 1.45em;
    margin-bottom: 14px;
    overflow: hidden;
    color: var(--muted);
    font-size: var(--fs-label);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .due,
  .known {
    color: var(--muted);
    font-size: var(--fs-control);
    font-variant-numeric: tabular-nums;
  }
  .due.some {
    color: var(--ink);
  }
  .meter {
    grid-column: 1 / -1;
    margin-top: 8px;
  }
  .more {
    position: absolute;
    top: 45px;
    right: 8px;
    opacity: 0;
    transition: opacity var(--motion-ms, 140ms) ease;
  }
  .deck:is(:hover, :focus-within) .more,
  .more:has(:global([aria-expanded="true"])) {
    opacity: 1;
  }
  @media (hover: none) {
    .more {
      opacity: 1;
    }
  }
</style>
