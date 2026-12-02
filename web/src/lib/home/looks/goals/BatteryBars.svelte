<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import { loadGoals } from "./load.svelte";
  import { daysShort, goalIcon, goalPercent, goalTone, measureLine } from "./view";

  /**
   * Goals as battery bars (the owner's pick): each active goal a thick rounded bar filled as far
   * as it is along, its percentage bold in its colour. Small: glyph, bar, number. Medium: name,
   * percentage, bar. Large: its glyph on a coloured circle, then the measure and the days left.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadGoals(() => revision);
</script>

<Frame {id} title="Goals" icon="goals" opens="goals" onopen={() => onview?.("goals")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if data.goals && !data.goals.length}<p class="note">No goals yet.</p>
  {:else if data.goals}
    <ul class="bars">
      {#each data.goals as goal, index (goal.id)}
        {@const value = goalPercent(goal)}
        <li style:--tone={goalTone(index)}>
          <span class="disc" aria-hidden="true"><Icon name={goalIcon(goal)} size={16} /></span>
          <span class="name">{goal.title}</span>
          <b class="pct">{value}<small>%</small></b>
          <span class="bar" aria-hidden="true"><i style:width={`${value}%`}></i></span>
          {#if measureLine(goal) || daysShort(goal.days_left)}
            <span class="meta"><span>{measureLine(goal)}</span><span>{daysShort(goal.days_left)}</span></span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</Frame>

<style>
  .note {
    margin: auto 0;
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  .bars {
    flex: 1;
    display: grid;
    align-content: center;
    gap: 14px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* Small: a glyph, the bar, the number. */
  li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: "disc bar pct";
    align-items: center;
    gap: 8px;
  }
  .disc {
    grid-area: disc;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--tone);
    color: var(--tile-on-accent);
  }
  .disc :global(svg) {
    width: 13px;
    height: 13px;
  }
  .name {
    grid-area: name;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 600 var(--fs-subheading) / 1.25 var(--font-ui);
  }
  .pct {
    grid-area: pct;
    min-width: 2ch;
    text-align: right;
    color: color-mix(in oklab, var(--tone) 62%, var(--tile-ink));
    font-family: var(--tile-number-font);
    font-size: 15px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .pct small {
    font-size: 0.62em;
  }
  .bar {
    grid-area: bar;
    display: flex;
    height: 22px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .bar i {
    border-radius: inherit;
    background: var(--tone);
  }
  .meta {
    grid-area: meta;
    display: flex;
    justify-content: space-between;
    gap: 12px;
    color: var(--tile-muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  /* Small keeps the name for the ear only; the bar says the rest. */
  .name,
  .pct small {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .meta {
    display: none;
  }
  /* Medium: the name and the percentage over a slimmer bar. */
  @container look (min-width: 250px) {
    .bars {
      gap: 12px;
    }
    li {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas: "name pct" "bar bar";
      gap: 6px 10px;
    }
    .disc {
      display: none;
    }
    .name,
    .pct small {
      position: static;
      width: auto;
      height: auto;
      clip-path: none;
    }
    .name {
      overflow: hidden;
    }
    .pct {
      font-size: 16px;
    }
    .bar {
      height: 9px;
    }
  }
  /* Large: the glyph on its circle, a thicker bar, then the measure and the days left. */
  @container look (min-width: 540px) {
    .bars {
      gap: 18px;
    }
    li {
      grid-template-columns: auto minmax(0, 1fr) auto;
      grid-template-areas: "disc name pct" "bar bar bar" "meta meta meta";
      gap: 8px 10px;
    }
    .disc {
      display: grid;
      width: 28px;
      height: 28px;
    }
    .disc :global(svg) {
      width: 16px;
      height: 16px;
    }
    .pct {
      font-size: 19px;
    }
    .bar {
      height: 14px;
    }
    .meta {
      display: flex;
    }
  }
</style>
