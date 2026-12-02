<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Head from "./Head.svelte";
  import Spark from "./Spark.svelte";
  import Status from "./Status.svelte";
  import Trend from "./Trend.svelte";
  import { pipeline } from "./pipeline.svelte";

  /**
   * Applications as a stock ticker: the active total, large, with how it moved this week;
   * its line over the last 30 days; a tile per stage, with an arrow where applications
   * reached it this week. Without dates on the applications, the counts alone.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = pipeline(() => revision);
  const summary = $derived(data.summary);
  const week = $derived(summary?.week ?? null);
  const moved = (delta: number) => `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${Math.abs(delta)} this week`;
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
  {#if summary && !data.error && summary.total}
    <Head {id} title="Applications" opens="applications" onopen={() => onview?.("pipeline")} quiet />
    <div class="top">
      <div class="lead">
        <p class="total"><strong class="figure">{summary.total}</strong></p>
        <p class="sub">Applications{#if week !== null}<b class:up={week > 0} class:down={week < 0}>{moved(week)}</b>{/if}</p>
      </div>
      {#if week !== null}<Trend delta={week} label={moved(week)} />{/if}
    </div>
    {#if summary.series}
      <div class="line"><Spark series={summary.series} area dot label="Active applications over the last 30 days" /></div>
    {/if}
    <dl class="stages" class:alone={!summary.series}>
      {#each summary.stages as stage (stage.key)}
        <div style:--tone={stage.tone}>
          <dt>{stage.label}</dt>
          <dd>{stage.count}</dd>
          {#if stage.entered}<Trend delta={stage.entered} label={`${stage.entered} new this week`} small />{/if}
        </div>
      {/each}
    </dl>
  {:else}
    <Head {id} title="Applications" icon="applications" opens="applications" onopen={() => onview?.("pipeline")} quiet={!summary && !data.error} />
    {#if data.error || summary}<Status error={data.error} {onview} />{/if}
  {/if}
  </div>
</section>

<style>
  .look {
    position: relative;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    min-width: 0;
    height: 100%;
    color: var(--tile-ink);
  }
  .frame {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
  }
  p {
    margin: 0;
    color: inherit;
  }
  .top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }
  .lead {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .figure {
    display: block;
    color: var(--tile-ink);
    font: var(--tile-number-weight) clamp(40px, 14cqi, 64px) / 0.95 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .sub {
    display: flex;
    flex-wrap: wrap;
    gap: 0 6px;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .sub b {
    color: var(--tile-ink);
    font-weight: 600;
    white-space: nowrap;
  }
  .sub b.up {
    color: color-mix(in srgb, var(--success) 58%, var(--tile-ink));
  }
  .sub b.down {
    color: color-mix(in srgb, var(--error) 58%, var(--tile-ink));
  }
  .line {
    flex: 1 1 36px;
    min-height: 36px;
    color: var(--tile-accent);
  }
  .stages {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    margin: 0;
  }
  .stages div {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 4px;
    min-width: 0;
    padding: 7px 8px 7px 10px;
    border-radius: var(--tile-inner-radius);
    background: var(--tile-well);
  }
  dd {
    order: -1;
    grid-column: 1;
    margin: 0;
    color: var(--tile-ink);
    font: 600 17px/1.15 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  dt {
    grid-column: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .stages :global(.trend) {
    grid-column: 2;
    grid-row: 1 / 3;
  }
  /* A narrow tile: the figure and its line; the stages only when there is no line to draw. */
  @container (max-width: 399.98px) {
    .stages:not(.alone) {
      display: none;
    }
    .stages :global(.trend) {
      display: none;
    }
  }
  /* Wide: the figure at the left, its line beside it, the stages across the foot. */
  @container (min-width: 400px) {
    .frame:has(.line) {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
      grid-template-rows: auto minmax(0, 1fr) auto;
      column-gap: 18px;
    }
    .frame:has(.line) .top {
      grid-row: 2;
      align-self: end;
    }
    .frame:has(.line) .top :global(.trend) {
      display: none;
    }
    .line {
      grid-column: 2;
      grid-row: 2;
      align-self: stretch;
      min-height: 56px;
    }
    .stages {
      grid-column: 1 / -1;
      grid-row: 3;
    }
    dd {
      font-size: 20px;
    }
    dt {
      font-size: var(--fs-label);
    }
  }
</style>
