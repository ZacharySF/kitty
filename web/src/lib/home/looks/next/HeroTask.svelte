<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import Note from "./Note.svelte";
  import { kindIcon, UpNext, VERB_GLYPH } from "./upNext.svelte";

  /**
   * Big count, one hero task (the owner's pick): how many things are due as a giant number, the
   * soonest on a raised card of its own with a tall Done (a task or reminder) or Start/Open
   * (anything else) and a round Later, and on a wide tile the next three beside it.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = new UpNext();
  $effect(() => {
    void revision;
    void data.load();
  });
  const hero = $derived(data.rows?.[0]);
  const rest = $derived(data.rows?.slice(1, 4) ?? []);
</script>

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} />
  <Note {data} />
  {#if hero}
    {@const verb = data.verb(hero)}
    <div class="layout">
      <p class="total"><span class="n">{data.rows?.length}</span><span class="by">{data.by()}</span></p>
      <div class="hero" class:late={hero.overdue} style:--tone={hero.tone}>
        <span class="tag"><span class="disc"><Icon name={kindIcon(hero.kind)} size={14} /></span>{hero.kind}</span>
        <button type="button" class="title" title={`Open ${hero.title}`} onclick={() => data.open(hero, onview)}>{hero.title}</button>
        <span class="line">{data.line(hero)}{#if !hero.overdue && data.soon(hero)}<span class="soon">{data.soon(hero)}</span>{/if}</span>
        <div class="acts">
          <!-- One button for whichever item is the hero, so focus stays on it as the next one comes forward. -->
          <button type="button" class="main" aria-label={`${verb}: ${hero.title}`} aria-disabled={data.pending.has(hero.key)}
            onclick={() => data.act(hero, onview)}><Glyph name={VERB_GLYPH[verb]} size={20} /><span class="word">{verb}</span></button>
          {#if data.canFinish(hero)}
            <button type="button" class="later" aria-label={`${data.deferLabel(hero)}: ${hero.title}`} title={data.deferLabel(hero)}
              aria-disabled={data.pending.has(hero.key)} onclick={() => data.defer(hero)}><Glyph name="later" size={20} /></button>
          {/if}
        </div>
      </div>
      {#if rest.length}
        <ul class="rest">
          {#each rest as row (row.key)}
            <li><button type="button" onclick={() => data.open(row, onview)}><span class="what">{row.title}</span><time class:late={row.overdue}>{row.overdue ? "Overdue" : row.when}</time></button></li>
          {/each}
        </ul>
      {/if}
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
  .layout {
    flex: 1 1 auto;
    display: grid;
    align-content: start;
    gap: 10px;
    min-width: 0;
  }
  .total {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin: 0;
    color: var(--tile-ink);
  }
  .n {
    font-family: var(--tile-number-font);
    font-weight: var(--tile-number-weight);
    font-size: 64px;
    line-height: 0.95;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .by {
    color: var(--tile-muted);
    font: 500 var(--fs-label) / 1.2 var(--font-ui);
  }
  .hero {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    padding: 14px 14px 12px 16px;
    border-radius: var(--tile-inner-radius);
    background: var(--tile-well-hi);
  }
  .tag {
    display: inline-flex;
    align-items: center;
    gap: 7px;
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
  .title {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    min-height: 24px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--tile-ink);
    font: 600 17px / 1.25 var(--font-ui);
    text-align: left;
  }
  .title:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    color: var(--tile-muted);
    font: 500 var(--fs-label) / 1.3 var(--font-ui);
  }
  .late .line {
    color: var(--warning);
  }
  .soon {
    color: var(--tile-accent-ink);
  }
  .acts {
    display: flex;
    gap: 8px;
    margin-top: auto;
    padding-top: 8px;
  }
  .acts button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 48px;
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
    width: 48px;
    padding: 0;
    background: var(--tile-well);
    color: var(--tile-ink);
  }
  .rest {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .rest li + li {
    border-top: 1px solid var(--tile-well);
  }
  .rest button {
    display: flex;
    align-items: baseline;
    gap: 12px;
    width: 100%;
    min-height: 40px;
    padding: 8px 2px;
    border: 0;
    background: none;
    color: var(--tile-ink);
    font: 500 14px / 1.3 var(--font-ui);
    text-align: left;
  }
  .rest button:hover .what {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .what {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  time {
    flex: none;
    color: var(--tile-muted);
    font: 500 var(--fs-label) / 1.3 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  time.late {
    color: var(--warning);
  }

  /* Small: the count and the hero; the rest wait for a wider tile, and Done is a round check. */
  @container (max-width: 319.98px) {
    .rest,
    .word {
      display: none;
    }
    .hero {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      column-gap: 10px;
      padding: 12px 10px 10px 14px;
    }
    .tag,
    .title,
    .line {
      grid-column: 1;
    }
    .title {
      font-size: 15px;
    }
    .acts {
      grid-column: 2;
      grid-row: 1 / 4;
      align-self: end;
      margin: 0;
      padding: 0;
    }
    .acts .main {
      width: 44px;
      height: 44px;
      padding: 0;
    }
  }
  /* Medium: the number on the left, the hero card filling the right. */
  @container (min-width: 320px) {
    .layout {
      grid-template-columns: minmax(96px, 0.42fr) minmax(0, 1fr);
      column-gap: 14px;
      align-content: stretch;
    }
    .total {
      flex-direction: column;
      align-items: start;
      align-self: end;
      gap: 4px;
    }
    .n {
      font-size: clamp(64px, 26cqi, 96px);
    }
    .rest {
      grid-column: 1 / -1;
    }
  }
  /* Large: the next three beside the hero. */
  @container (min-width: 560px) {
    .layout {
      grid-template-columns: minmax(120px, 0.6fr) minmax(0, 1.2fr) minmax(0, 1fr);
    }
    .n {
      font-size: clamp(80px, 18cqi, 128px);
    }
    .rest {
      grid-column: 3;
    }
    .title {
      font-size: 20px;
    }
  }
</style>
