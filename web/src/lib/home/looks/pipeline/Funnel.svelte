<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Head from "./Head.svelte";
  import Status from "./Status.svelte";
  import { pipeline } from "./pipeline.svelte";

  /**
   * Applications in Material tonal steps: the active total, then the stages as a funnel of
   * capsules, each as wide as its share of the busiest and one step deeper in the widget's
   * colour.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = pipeline(() => revision);
  const summary = $derived(data.summary);
  const STEPS = [30, 48, 72, 100];
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
  {#if summary && !data.error && summary.total}
    <Head {id} title="Applications" opens="applications" onopen={() => onview?.("pipeline")} quiet />
    <p class="fig"><b>{summary.total}</b><span>Active applications</span></p>
    <ol class="funnel">
      {#each summary.stages as stage, index (stage.key)}
        <li class:deep={STEPS[index] >= 72} style:width={`${34 + 66 * (stage.count / summary.most)}%`} style:--step={`${STEPS[index]}%`}>
          <b>{stage.count}</b><span>{stage.label}</span>
        </li>
      {/each}
    </ol>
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
  p,
  ol {
    margin: 0;
    padding: 0;
    color: inherit;
    list-style: none;
  }
  .fig {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 10px;
  }
  .fig b {
    color: var(--tile-ink);
    font: var(--tile-number-weight) clamp(40px, 14cqi, 60px) / 0.95 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .fig span {
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .funnel {
    flex: 1;
    display: grid;
    align-content: end;
    justify-items: center;
    gap: 4px;
  }
  .funnel li {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 0;
    height: 22px;
    padding: 0 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--tile-accent) var(--step), transparent);
    color: var(--tile-ink);
    font-size: 11.5px;
    white-space: nowrap;
    box-sizing: border-box;
  }
  .funnel li.deep {
    color: var(--tile-on-accent);
  }
  .funnel b {
    font: 600 13px/1 var(--tile-number-font);
    font-variant-numeric: tabular-nums;
  }
  /* The stage names only where the capsules have room for them. */
  .funnel span {
    display: none;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @container (min-width: 300px) {
    .funnel span {
      display: inline;
    }
  }
  /* Wide: the total at the left, the funnel beside it. */
  @container (min-width: 400px) {
    .frame:has(.funnel) {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
      align-items: center;
      column-gap: 22px;
    }
    .fig {
      grid-row: 2;
      flex-direction: column;
      align-items: flex-start;
    }
    .funnel {
      grid-row: 2;
      align-content: center;
      gap: 6px;
    }
    .funnel li {
      height: 28px;
      font-size: var(--fs-label);
    }
    .funnel b {
      font-size: 15px;
    }
  }
</style>
