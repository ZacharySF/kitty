<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Head from "./Head.svelte";
  import Ring from "./Ring.svelte";
  import Status from "./Status.svelte";
  import { pipeline } from "./pipeline.svelte";

  /**
   * Applications as an iOS disk tile: the active total inside a ring split by stage, each
   * stage's count beside it on a coloured icon circle, and how many applications heard back
   * as a battery bar, where the server counts it.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = pipeline(() => revision);
  const summary = $derived(data.summary);
  const parts = $derived(summary ? summary.stages.map((stage) => [stage.count / Math.max(1, summary.total), stage.tone] as [number, string]) : []);
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
  <Head {id} title="Applications" icon="applications" opens="applications" onopen={() => onview?.("pipeline")} />
  {#if summary && !data.error && summary.total}
    <div class="body">
      <Ring {parts} size={112} thick={13}>
        <strong class="mid">{summary.total}</strong>
        <small>active</small>
      </Ring>
      <div class="side">
        <ul class="list">
          {#each summary.stages as stage (stage.key)}
            <li style:--tone={stage.tone}>
              <span class="badge"><Icon name={stage.icon} size={15} /></span>
              <span class="two"><span>{stage.label}</span><b>{stage.count}</b></span>
            </li>
          {/each}
        </ul>
        {#if summary.heard !== null}
          <div class="meter">
            <p><span>Heard back</span><b>{Math.round(summary.heard * 100)}%</b></p>
            <span class="track"><i style:width={`${summary.heard * 100}%`}></i></span>
          </div>
        {/if}
      </div>
    </div>
  {:else if data.error || summary}<Status error={data.error} {onview} />{/if}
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
    gap: 12px;
    min-width: 0;
    min-height: 0;
  }
  p {
    margin: 0;
    color: inherit;
  }
  .body {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    min-height: 0;
  }
  .mid {
    color: var(--tile-ink);
    font: var(--tile-number-weight) 30px/1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .body small {
    margin-top: 4px;
    color: var(--tile-muted);
    font-size: 11.5px;
  }
  .side {
    display: none;
    flex: 1;
    min-width: 0;
    gap: 12px;
  }
  .list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .list li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  /* A coloured icon circle: its glyph near-black or near-white, whichever reads on the stage's colour. */
  .badge {
    flex: none;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--tone);
    color: var(--solid-void);
    color: oklch(from var(--tone) clamp(0.13, (0.565 - l) * 1000, 0.99) calc(c * 0.12) h);
  }
  .two {
    display: grid;
    min-width: 0;
    color: var(--tile-muted);
    font-size: var(--fs-label);
    line-height: 1.2;
  }
  .two span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .two b {
    color: var(--tile-ink);
    font: 700 16px/1.2 var(--tile-number-font);
    font-variant-numeric: tabular-nums;
  }
  .meter {
    display: grid;
    gap: 6px;
  }
  .meter p {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .meter b {
    color: var(--tile-ink);
    font: 700 15px/1 var(--tile-number-font);
  }
  /* A battery bar, filled in the success colour from the left. */
  .track {
    display: block;
    height: 12px;
    border-radius: 999px;
    background: var(--tile-well);
    overflow: hidden;
  }
  .track i {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--success);
  }
  /* Wide enough: the stages beside the ring. */
  @container (min-width: 400px) {
    .body {
      justify-content: flex-start;
    }
    .side {
      display: grid;
    }
    .mid {
      font-size: 34px;
    }
  }
</style>
