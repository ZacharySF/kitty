<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import Note from "./Note.svelte";
  import { kindIcon, UpNext, VERB_GLYPH } from "./upNext.svelte";

  /**
   * One card at a time (Material timers): the items as a stack, the top card's number huge (days
   * late or to go, a countdown, cards due), a tall Done (or Start/Open) and a round Later. Done and
   * Later take a task or reminder off for real; Skip only brings the next card forward here.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = new UpNext();
  $effect(() => {
    void revision;
    void data.load();
  });
  let at = $state(0);
  const rows = $derived(data.rows ?? []);
  const top = $derived(rows.length ? at % rows.length : 0);
  /** The top card and the two behind it. */
  const deck = $derived(rows.length ? [0, 1, 2].slice(0, rows.length).map((depth) => ({ depth, index: (top + depth) % rows.length })) : []);
  const card = $derived(rows[top]);
</script>

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} meta={rows.length ? `${top + 1} of ${rows.length}` : ""} />
  <Note {data} />
  {#if card}
    {@const verb = data.verb(card)}
    <div class="deck">
      {#each deck as { depth, index } (rows[index].key)}
        {@const row = rows[index]}
        {@const figure = data.figure(row)}
        <article class="card" class:back={depth > 0} class:late={row.overdue} style:--d={depth} style:z-index={3 - depth} style:--tone={row.tone}
          inert={depth > 0} aria-hidden={depth > 0} aria-label={depth ? undefined : row.title}>
          <header>
            <span class="disc"><Icon name={kindIcon(row.kind)} size={14} /></span>
            <span class="kind">{row.kind}</span>
          </header>
          <p class="big"><b>{figure.big}</b><span>{figure.unit}</span></p>
          <button type="button" class="title" onclick={() => data.open(row, onview)}>{row.title}</button>
        </article>
      {/each}
      <!-- One set of buttons for whichever card is on top, so focus stays as the next comes forward. -->
      <div class="acts">
        <button type="button" class="main" aria-label={`${verb}: ${card.title}`} title={verb} aria-disabled={data.pending.has(card.key)}
          onclick={() => data.act(card, onview)}><Glyph name={VERB_GLYPH[verb]} size={22} /><span class="word">{verb}</span></button>
        {#if data.canFinish(card) || rows.length > 1}
          {@const later = data.canFinish(card) ? data.deferLabel(card) : "Skip"}
          <button type="button" class="later" aria-label={`${later}: ${card.title}`} title={later} aria-disabled={data.pending.has(card.key)}
            onclick={() => (data.canFinish(card) ? data.defer(card) : (at = top + 1))}><Glyph name={data.canFinish(card) ? "later" : "open"} size={22} /></button>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  .look {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    color: var(--tile-ink);
    container-type: inline-size;
  }
  .deck {
    flex: 1 1 auto;
    display: grid;
    min-height: 0;
    padding-top: 16px;
  }
  .card,
  .acts {
    grid-area: 1 / 1;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 14px 16px 76px;
    border-radius: var(--tile-inner-radius);
    background: var(--tile-well-hi);
    transform-origin: 50% 0;
    transform: translateY(calc(var(--d) * -8px)) scale(calc(1 - var(--d) * 0.06));
    transition: transform var(--motion-ms, 220ms) var(--motion-ease, ease-in-out);
  }
  /* A card further back shows only its edge above the one in front (the cards are see-through glass). */
  .card.back {
    background: var(--tile-well);
    clip-path: inset(0 0 calc(100% - var(--d) * 8px - 1px) 0 round var(--tile-inner-radius) var(--tile-inner-radius) 0 0);
  }
  .card.back > * {
    visibility: hidden;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--tile-muted);
    font: 600 var(--fs-label) / 1.2 var(--font-ui);
  }
  .disc {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: var(--tone);
    color: var(--solid-void, #141414);
  }
  .late .disc {
    background: var(--warning);
  }
  .big {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 10px;
    margin: 0;
    color: var(--tile-ink);
  }
  .big b {
    font-family: var(--tile-number-font);
    font-weight: var(--tile-number-weight);
    font-size: clamp(40px, 16cqi, 72px);
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .big span {
    color: var(--tile-muted);
    font: 500 var(--fs-label) / 1.2 var(--font-ui);
  }
  .late .big b,
  .late .big span {
    color: var(--warning);
  }
  .title {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    padding: 0;
    border: 0;
    background: none;
    color: var(--tile-ink);
    font: 600 15px / 1.25 var(--font-ui);
    text-align: left;
  }
  .title:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .acts {
    z-index: 4;
    align-self: end;
    display: flex;
    gap: 8px;
    padding: 0 12px 12px;
  }
  .acts button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 52px;
    padding: 0 18px;
    border: 0;
    border-radius: 999px;
    font: 600 15px / 1 var(--font-ui);
  }
  .main {
    flex: 1 1 auto;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .acts .later {
    flex: none;
    width: 52px;
    padding: 0;
    background: var(--tile-well);
    color: var(--tile-ink);
  }
  /* Small: one round button at the foot, right. */
  @container (max-width: 319.98px) {
    .acts {
      justify-content: end;
    }
    .acts .main {
      flex: none;
      width: 48px;
      height: 48px;
      padding: 0;
    }
    .word,
    .acts .later {
      display: none;
    }
    .card {
      padding-bottom: 14px;
      padding-right: 72px;
    }
  }
  /* Medium: the number and title left, two tall pills right. */
  @container (min-width: 320px) {
    .card {
      padding: 14px 140px 14px 18px;
    }
    .acts {
      justify-self: end;
      align-self: stretch;
      padding: 10px;
    }
    .acts button {
      width: 56px;
      height: auto;
      padding: 0;
    }
    .acts .later {
      width: 56px;
    }
    .main {
      flex: none;
    }
    .word {
      display: none;
    }
  }
  /* Large: a full card, its number huge, wide Done and a round Later at its foot. */
  @container (min-width: 560px) {
    .card {
      padding: 20px 20px 96px;
    }
    .big {
      flex-direction: column;
      align-items: start;
    }
    .big b {
      font-size: clamp(72px, 16cqi, 128px);
    }
    .title {
      font-size: 20px;
    }
    .acts {
      justify-self: stretch;
      align-self: end;
      padding: 0 16px 16px;
    }
    .acts button {
      height: 64px;
      padding: 0 20px;
    }
    .main {
      flex: 1 1 auto;
    }
    .word {
      display: inline;
    }
    .acts .later {
      width: 64px;
      padding: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .card {
      transition: none;
    }
  }
  :global(:root[data-motion="reduced"]) .card {
    transition: none;
  }
</style>
