<script lang="ts">
  import type { Snippet } from "svelte";
  import Screen from "./Screen.svelte";
  import Segments from "./Segments.svelte";
  import type { Question } from "./spec";

  /**
   * One question: Today, then one mock per option in the spec's letters. Side by side shows
   * them all; actual size shows one at a time at the app's width, scaled to fit.
   */
  let { section, q, mock }: { section: string; q: Question; mock: Snippet<[string]> } = $props();

  let mode = $state("side");
  let shown = $state("today");
  const views = $derived([{ k: "today", text: q.today, shipped: false }, ...q.options]);
  const current = $derived(views.find((view) => view.k === shown) ?? views[0]);
  const name = (k: string) => (k === "today" ? "Today" : k);
</script>

{#snippet caption(view: { k: string; text: string; shipped?: boolean })}
  <p class="caption">
    <span class="letter" class:today={view.k === "today"}>{name(view.k)}</span>
    <span class="text">{view.text}{#if view.shipped}{" "}<b class="shipped">(shipped)</b>{/if}</span>
  </p>
{/snippet}

<article class="card" id={`${section}:${q.id}`} aria-labelledby={`${section}-${q.id}-title`}>
  <header>
    <div class="heading">
      <h3 id={`${section}-${q.id}-title`}><span class="qid">{q.id}</span>{q.title}</h3>
      <p class="about">{q.about}</p>
    </div>
    <Segments label={`How ${q.id} is shown`} bind:value={mode} items={[{ id: "side", label: "Side by side" }, { id: "actual", label: "Actual size" }]} />
  </header>
  {#if mode === "side"}
    <div class="grid">
      {#each views as view (view.k)}
        <figure data-option={view.k}>
          {@render caption(view)}
          <Screen label={`${q.id} ${name(view.k)}`}>{@render mock(view.k)}</Screen>
        </figure>
      {/each}
    </div>
  {:else}
    <div class="actual">
      <Segments label={`Option of ${q.id}`} bind:value={shown} items={views.map((view) => ({ id: view.k, label: name(view.k) }))} />
      <figure data-option={current.k}>
        {@render caption(current)}
        <Screen label={`${q.id} ${name(current.k)}`}>{@render mock(current.k)}</Screen>
      </figure>
    </div>
  {/if}
</article>

<style>
  .card {
    display: grid;
    gap: 18px;
    padding: 28px 0 8px;
    border-top: 1px solid var(--hairline);
    scroll-margin-top: 132px;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px 24px;
  }
  .heading {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  h3 {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin: 0;
    font: 600 var(--fs-heading) / 1.3 var(--font-ui);
  }
  .qid {
    color: var(--subtle);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .about {
    margin: 0;
    color: var(--muted);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 560px), 1fr));
    gap: 28px 24px;
  }
  figure {
    display: grid;
    align-content: start;
    gap: 10px;
    margin: 0;
    min-width: 0;
  }
  .caption {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin: 0;
    min-height: 38px;
    line-height: 1.45;
  }
  .letter {
    flex: none;
    display: inline-grid;
    place-items: center;
    min-width: 24px;
    height: 24px;
    padding: 0 7px;
    border-radius: var(--r-control);
    background: var(--ink);
    color: var(--solid-void, var(--canvas));
    font-weight: 600;
    font-size: var(--fs-label);
  }
  .letter.today {
    background: transparent;
    color: var(--ink);
    box-shadow: inset 0 0 0 1px var(--border);
  }
  .text {
    min-width: 0;
    color: var(--ink);
  }
  .shipped {
    color: var(--success);
    font-weight: 600;
  }
  .actual {
    display: grid;
    gap: 14px;
    justify-items: start;
  }
  .actual figure {
    width: 100%;
  }
</style>
