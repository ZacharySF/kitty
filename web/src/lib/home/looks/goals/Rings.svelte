<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import Ring from "./Ring.svelte";
  import { loadGoals } from "./load.svelte";
  import { daysShort, goalPercent, goalTone, soonest } from "./view";

  /**
   * Goals as StandBy rings: one ring per goal, its percentage bold inside. Small: the goal due
   * first alone. Medium: the rings side by side, each named under it. Large: a list, each ring
   * beside the goal's name and the days left.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadGoals(() => revision);
  const first = $derived(soonest(data.goals ?? []));
</script>

<Frame {id} title="Goals" icon="goals" opens="goals" onopen={() => onview?.("goals")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if data.goals && !data.goals.length}<p class="note">No goals yet.</p>
  {:else if data.goals}
    <ul class="rings">
      {#each data.goals as goal, index (goal.id)}
        <li class:first={goal === first}>
          <Ring stroke={11} parts={[{ value: goalPercent(goal), tone: goalTone(index) }]}>
            <b class="pct">{goalPercent(goal)}<small>%</small></b>
          </Ring>
          <span class="text">
            <span class="name">{goal.title}</span>
            {#if daysShort(goal.days_left)}<span class="days">{daysShort(goal.days_left)}</span>{/if}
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
  .rings {
    flex: 1;
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* Small: the goal due first, alone, its ring as large as the tile allows. */
  li {
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
    --ring: clamp(72px, 36cqi, 104px);
  }
  li.first {
    display: flex;
  }
  .pct {
    color: var(--tile-ink);
    font-family: var(--tile-number-font);
    font-size: calc(var(--ring) * 0.25);
    font-weight: 700;
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .pct small {
    margin-left: 1px;
    font-size: 0.6em;
    font-weight: 600;
  }
  .text {
    display: grid;
    justify-items: center;
    gap: 3px;
    min-width: 0;
    max-width: 100%;
  }
  .name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .days {
    display: none;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  /* Medium: every ring side by side, each named under it. */
  @container look (min-width: 250px) {
    .rings {
      grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
      align-items: center;
      gap: 8px;
    }
    li {
      display: flex;
      --ring: clamp(64px, 22cqi, 96px);
    }
  }
  /* Large: a list, each ring beside its goal's name and the days left. */
  @container look (min-width: 540px) {
    .rings {
      grid-template-columns: none;
      align-content: start;
      gap: 12px;
    }
    li {
      flex-direction: row;
      justify-content: flex-start;
      gap: 14px;
      --ring: 64px;
    }
    .text {
      justify-items: start;
    }
    .name {
      color: var(--tile-ink);
      font: 600 var(--fs-subheading) / 1.25 var(--font-ui);
      white-space: normal;
    }
    .days {
      display: block;
    }
  }
</style>
