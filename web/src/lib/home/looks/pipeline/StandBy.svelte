<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Head from "./Head.svelte";
  import Status from "./Status.svelte";
  import { monthGrid } from "./data";
  import { pipeline } from "./pipeline.svelte";

  /**
   * Applications as iOS StandBy: the active total, giant, in the widget's colour; on a wide
   * tile the last four weeks as a month grid, each day you sent an application that is
   * still open dotted in the colour of the furthest stage it reached; else (and on a narrow
   * tile) each stage's count beside its colour.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = pipeline(() => revision);
  const summary = $derived(data.summary);
  const weeks = $derived(data.answer ? monthGrid(data.answer, new Date(), 4) : null);
  const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
  /** Only how far an application got wears a colour; one still waiting stays neutral. */
  const shade = (stage: string) => (stage === "applied" ? "var(--tile-well-hi)" : summary?.stages.find((one) => one.key === stage)?.tone);
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="frame" class:month={!!weeks}>
  {#if summary && !data.error && summary.total}
    <Head {id} title="Applications" opens="applications" onopen={() => onview?.("pipeline")} quiet />
    <div class="lead">
      <b class="giant">{summary.total}</b>
      <span class="side">
        <span>Applications</span>
        {#if summary.week !== null}<small><em>{summary.week > 0 ? "+" : summary.week < 0 ? "−" : ""}{Math.abs(summary.week)}</em> this week</small>{/if}
      </span>
    </div>
    <ul class="legend">
      {#each summary.stages as stage (stage.key)}
        <li style:--shade={shade(stage.key)}><i></i><b>{stage.count}</b><span>{stage.label}</span></li>
      {/each}
    </ul>
    {#if weeks}
      <div class="cal" role="img" aria-label="Open applications by the day you sent them, the last four weeks">
        {#each WEEKDAYS as day, index (index)}<span class="wd">{day}</span>{/each}
        {#each weeks.flat() as day (day.date.getTime())}
          <span class="day" class:sent={!!day.stage} class:toned={!!day.stage && day.stage !== "applied"} class:today={day.today} class:future={day.future} style:--shade={day.stage ? shade(day.stage) : null}>{day.date.getDate()}</span>
        {/each}
      </div>
    {/if}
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
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .lead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    min-width: 0;
  }
  .giant {
    color: var(--tile-accent-ink);
    font: 700 clamp(56px, 22cqi, 92px) / 0.85 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .side {
    display: grid;
    gap: 4px;
    min-width: 0;
    font: 600 15px/1.15 var(--font-ui);
    text-align: right;
  }
  .side small {
    color: var(--tile-muted);
    font-size: var(--fs-label);
    font-weight: 400;
  }
  em {
    color: color-mix(in srgb, var(--success) 58%, var(--tile-ink));
    font-style: normal;
    font-weight: 600;
  }
  .legend {
    margin-top: auto;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 8px;
    color: var(--tile-muted);
    font-size: 11.5px;
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    white-space: nowrap;
  }
  .legend span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .legend i {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--shade);
  }
  .legend b {
    color: var(--tile-ink);
    font: 700 13px/1 var(--tile-number-font);
  }
  .cal {
    display: none;
  }
  /* Wide, with dates: the figure at the left, the month grid filling the rest. */
  @container (min-width: 400px) {
    .frame.month {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) auto;
      column-gap: 24px;
      row-gap: 8px;
    }
    .month .lead {
      grid-row: 2;
      flex-direction: column;
      align-items: flex-start;
      justify-content: center;
      gap: 8px;
    }
    .month .side {
      text-align: left;
    }
    .month .legend {
      grid-row: 3;
      grid-column: 1;
      grid-template-columns: repeat(2, auto);
    }
    .month .cal {
      grid-column: 2;
      grid-row: 1 / 4;
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      align-content: center;
      gap: 2px;
      min-width: 0;
    }
    .frame:not(.month) .legend {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .frame:not(.month) .lead {
      justify-content: flex-start;
    }
    .frame:not(.month) .side {
      padding-left: 16px;
      border-left: 2px solid var(--tile-well-hi);
      text-align: left;
    }
  }
  .wd,
  .day {
    display: grid;
    place-items: center;
    height: 22px;
    font: 500 11.5px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .wd {
    height: 16px;
    color: var(--tile-muted);
    font-size: 10.5px;
    font-weight: 600;
  }
  .day {
    color: var(--tile-muted);
  }
  .day.sent {
    justify-self: center;
    width: 22px;
    border-radius: 50%;
    background: var(--shade);
    color: var(--tile-ink);
    font-weight: 700;
  }
  /* A stage's colour carries near-black or near-white figures, whichever reads on it. */
  .day.toned {
    color: var(--solid-void);
    color: oklch(from var(--shade) clamp(0.13, (0.565 - l) * 1000, 0.99) calc(c * 0.12) h);
  }
  .day.today {
    justify-self: center;
    width: 22px;
    border-radius: 50%;
    outline: 1.5px solid var(--tile-accent);
    outline-offset: 1px;
    color: var(--tile-ink);
  }
  /* Days still to come: lighter, at the same contrast. */
  .day.future {
    font-weight: 300;
  }
</style>
