<script lang="ts">
  import { api } from "../api";
  import Icon from "../Icon.svelte";
  import { typesetHtml } from "../math/tex";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import { cardStatus } from "./decks";
  import { GRADES } from "./grades";
  import type { Card, Note } from "./types";

  /** The open card: both sides, how well it is remembered, and what can be done with it. Loads again when `revision` changes. */
  let { cardId, note, revision, busy, onedit, onaction, onnote, onclose }: {
    cardId: number;
    note: Note;
    revision: number;
    busy: boolean;
    onedit: () => void;
    onaction: (card: Pick<Card, "id" | "revision">, action: "suspend" | "bury", value: boolean) => void;
    onnote: (action: "archive" | "delete", value: boolean) => void;
    onclose: () => void;
  } = $props();
  type Detail = Card & { front: string; back: string; lapses: number; reviews: number; memory: { stability: number; difficulty: number; retrievability: number } | null };
  type Review = { id: number; rating: number; reviewed_at: string; mode: string; undone: number };

  let card = $state<Detail | null>(null);
  let reviews = $state<Review[]>([]);
  let error = $state("");
  let request = 0;
  $effect(() => {
    void revision;
    const id = cardId, current = ++request;
    error = "";
    Promise.all([api<{ card: Detail }>(`/flashcards/card?id=${id}`), api<{ reviews: Review[] }>(`/flashcards/history?card_id=${id}`)]).then(
      ([detail, history]) => {
        if (current !== request) return;
        card = detail.card;
        reviews = history.reviews.filter((review) => !review.undone).slice(0, 16).reverse();
      },
      (cause) => { if (current === request) error = (cause as Error).message; },
    );
  });

  const status = $derived(card ? cardStatus(card) : null);
  const buried = $derived(!!card?.buried_until && Date.parse(card.buried_until) > Date.now());
  /** A back that repeats its front ({{FrontSide}}) is already the whole card. */
  const whole = $derived(card ? (card.back.startsWith(card.front) ? card.back : `${card.front}<hr>${card.back}`) : "");
  const recall = $derived(card?.memory ? card.memory.retrievability : 0);
  const days = (value: number) => `${value < 10 ? value.toFixed(1) : Math.round(value)} days`;
  const facts = $derived.by<[string, string][]>(() => {
    if (!card) return [];
    return [
      ...(card.memory ? [["Lasts", days(card.memory.stability)], ["Difficulty", `${card.memory.difficulty.toFixed(1)} of 10`]] as [string, string][] : []),
      ...(card.reviews ? [["Reviews", String(card.reviews)]] as [string, string][] : []),
      ...(card.lapses ? [["Forgotten", card.lapses === 1 ? "once" : `${card.lapses} times`]] as [string, string][] : []),
      ...(note.tags.length ? [["Tags", note.tags.join(", ")]] as [string, string][] : []),
    ];
  });
  const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
</script>

<section class="detail" aria-label="Card details">
  <header>
    {#if status}<i style:background={status.tone}></i><span>{status.label}</span>{/if}
    <button type="button" class="button" onclick={onedit} disabled={busy}>Edit</button>
    {#if card}
      {@const open = card}
      <OverflowMenu label="Card actions" items={[
        { label: open.suspended ? "Unsuspend" : "Suspend", disabled: busy, onselect: () => onaction(open, "suspend", !open.suspended) },
        { label: buried ? "Bring back today" : "Skip until tomorrow", disabled: busy, onselect: () => onaction(open, "bury", !buried) },
        { label: note.archived ? "Restore" : "Archive", disabled: busy, onselect: () => onnote("archive", !note.archived) },
        { separator: true },
        { label: "Delete…", danger: true, disabled: busy, onselect: () => onnote("delete", true) },
      ]} />
    {/if}
    <button type="button" class="icon-button" aria-label="Close card" onclick={onclose}><Icon name="close" size={15} /></button>
  </header>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if card}
    <div class="text">{@html typesetHtml(whole)}</div>
    {#if card.memory}
      <div class="recall">
        <span>Recall now</span><b>{Math.round(recall * 100)}%</b>
        <span class="meter" role="meter" aria-label="Recall now" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(recall * 100)}
          style:--share={recall} style:--tone={recall < 0.85 ? "var(--warning)" : "var(--success)"}><i></i></span>
      </div>
    {/if}
    <dl>{#each facts as [name, value] (name)}<div><dt>{name}</dt><dd>{value}</dd></div>{/each}</dl>
    {#if reviews.length}
      <ul aria-label="Last reviews">
        {#each reviews as review (review.id)}
          {@const grade = GRADES[review.rating - 1]}
          {@const said = `${when(review.reviewed_at)}: ${grade.label}${review.mode === "regular" ? "" : " (practice)"}`}
          <li style:background={grade.color} title={said} aria-label={said}></li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  .detail {
    display: grid;
    align-content: start;
    gap: 18px;
    min-width: 0;
    padding: 12px 20px 24px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  header i {
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
  }
  header span {
    flex: 1;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .text {
    font-size: var(--fs-title);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .text :global(p) {
    color: inherit;
  }
  .text :global(img) {
    max-width: 100%;
    max-height: 260px;
  }
  .text :global(audio) {
    max-width: 100%;
  }
  .text :global(hr) {
    margin: 14px 0;
    border: 0;
    border-top: 1px solid var(--hairline);
  }
  .recall {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 6px;
    font-size: var(--fs-control);
  }
  .recall > span:first-child,
  dt {
    color: var(--muted);
  }
  .recall b {
    font-weight: 500;
  }
  .meter {
    grid-column: 1 / -1;
  }
  dl {
    margin: 0;
    font-size: var(--fs-control);
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 9px 0;
    border-top: 1px solid var(--hairline);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
    text-align: right;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    width: 12px;
    height: 12px;
    border-radius: min(3px, var(--r-panel));
  }
  p {
    margin: 0;
  }
</style>
