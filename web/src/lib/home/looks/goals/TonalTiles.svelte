<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import { loadGoals } from "./load.svelte";
  import { daysShort, goalIcon, goalPercent, goalTone } from "./view";

  /**
   * Goals as smart-home tiles: each goal a tonal tile of its colour whose fill rises as far as
   * the goal is along. Small: glyph and number only. Medium: the name too. Large: the days left.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadGoals(() => revision);
</script>

<Frame {id} title="Goals" icon="goals" opens="goals" onopen={() => onview?.("goals")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if data.goals && !data.goals.length}<p class="note">No goals yet.</p>
  {:else if data.goals}
    <ul class="cells">
      {#each data.goals as goal, index (goal.id)}
        {@const value = goalPercent(goal)}
        <li style:--tone={goalTone(index)}>
          <span class="level" style:transform={`scaleY(${value / 100})`} aria-hidden="true"></span>
          <span class="ico" aria-hidden="true"><Icon name={goalIcon(goal)} size={18} /></span>
          <span class="label">
            <span class="name">{goal.title}</span>
            <span class="meta"><b>{value}<small>%</small></b>{#if daysShort(goal.days_left)}<span class="days">{daysShort(goal.days_left)}</span>{/if}</span>
          </span>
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
  .cells {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    position: relative;
    isolation: isolate;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 96px;
    padding: 10px 6px 9px;
    overflow: hidden;
    border-radius: var(--tile-inner-radius);
    background: color-mix(in srgb, var(--tone) 14%, var(--tile-well));
  }
  /* The fill rises from the foot as far as the goal is along. */
  .level {
    position: absolute;
    z-index: -1;
    inset: 0;
    background: color-mix(in srgb, var(--tone) 46%, transparent);
    transform-origin: bottom;
  }
  .ico {
    display: grid;
    color: color-mix(in oklab, var(--tone) 70%, var(--tile-ink));
  }
  .label {
    display: grid;
    gap: 3px;
    min-width: 0;
    max-width: 100%;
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
  .meta {
    display: flex;
    align-items: baseline;
    gap: 8px;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .meta b {
    color: var(--tile-ink);
    font-family: var(--tile-number-font);
    font-size: 15px;
    font-weight: 700;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .meta small {
    font-size: 0.7em;
  }
  .days {
    display: none;
    color: var(--tile-ink);
  }
  /* Medium: tiles that name their goal. */
  @container look (min-width: 300px) {
    li {
      align-items: flex-start;
      padding: 10px;
    }
    .name {
      position: static;
      width: auto;
      height: auto;
      clip-path: none;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      -webkit-box-orient: vertical;
      white-space: normal;
      font: 600 var(--fs-label) / 1.25 var(--font-ui);
    }
  }
  /* Large: taller tiles that also count the days left. */
  @container look (min-width: 540px) {
    .cells {
      gap: 8px;
    }
    li {
      min-height: 120px;
      padding: 12px;
    }
    .name {
      font-size: var(--fs-subheading);
    }
    .days {
      display: inline;
    }
  }
</style>
