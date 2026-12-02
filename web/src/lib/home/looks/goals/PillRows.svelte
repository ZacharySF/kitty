<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import Ring from "./Ring.svelte";
  import { loadGoals } from "./load.svelte";
  import { daysShort, goalIcon, goalPercent } from "./view";

  /**
   * Goals as stacked pill rows in the widget's one colour: a leading glyph, the goal, and a
   * small trailing ring. Small: glyph, percentage, ring. Large: taller pills with the days left,
   * the percentage inside the ring.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadGoals(() => revision);
</script>

<Frame {id} title="Goals" icon="goals" opens="goals" onopen={() => onview?.("goals")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if data.goals && !data.goals.length}<p class="note">No goals yet.</p>
  {:else if data.goals}
    <ul class="rows">
      {#each data.goals as goal (goal.id)}
        {@const value = goalPercent(goal)}
        <li>
          <span class="glyph" aria-hidden="true"><Icon name={goalIcon(goal)} size={18} /></span>
          <span class="text">
            <span class="name">{goal.title}</span>
            {#if daysShort(goal.days_left)}<span class="days">{daysShort(goal.days_left)}</span>{/if}
          </span>
          <b class="pct">{value}<small>%</small></b>
          <Ring stroke={14} track="var(--tile-well-hi)" parts={[{ value, tone: "var(--tile-accent)" }]}>
            <b class="in" aria-hidden="true">{value}</b>
          </Ring>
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
  .rows {
    flex: 1;
    display: grid;
    align-content: center;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 40px;
    padding: 0 6px 0 12px;
    border-radius: 999px;
    background: var(--tile-well);
    --ring: 28px;
  }
  .glyph {
    flex: none;
    display: grid;
    color: var(--tile-accent-ink);
  }
  .text {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  /* Small keeps the name for the ear only. */
  .name {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .days {
    display: none;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .pct {
    flex: none;
    font-family: var(--tile-number-font);
    font-size: 14px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .pct small {
    font-size: 0.75em;
  }
  .in {
    display: none;
    font-family: var(--tile-number-font);
    font-size: 13px;
    font-weight: 700;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  /* Medium: each pill names its goal. */
  @container look (min-width: 250px) {
    .name {
      position: static;
      width: auto;
      height: auto;
      clip-path: none;
      overflow: hidden;
      text-overflow: ellipsis;
      font: 600 var(--fs-subheading) / 1.25 var(--font-ui);
    }
  }
  /* Large: taller pills, the days left, the percentage inside a larger ring. */
  @container look (min-width: 540px) {
    .rows {
      align-content: start;
      gap: 8px;
    }
    li {
      min-height: 64px;
      gap: 12px;
      padding: 0 8px 0 18px;
      --ring: 48px;
    }
    .glyph :global(svg) {
      width: 22px;
      height: 22px;
    }
    .name {
      display: -webkit-box;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      -webkit-box-orient: vertical;
      white-space: normal;
    }
    .days {
      display: block;
    }
    .pct {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .in {
      display: block;
    }
  }
</style>
