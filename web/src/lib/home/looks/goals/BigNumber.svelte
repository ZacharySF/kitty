<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import { loadGoals } from "./load.svelte";
  import { daysShort, goalPercent, goalTone, measureLine, soonest } from "./view";

  /**
   * Goals as a stock widget: the goal due first as one big figure with its measure, the others
   * as small sub-tiles beside it (under it while the tile is small, where they are left out).
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadGoals(() => revision);
  const hero = $derived(soonest(data.goals ?? []));
  const rest = $derived((data.goals ?? []).filter((goal) => goal !== hero));
  const toneOf = (goal: { id: unknown }) => goalTone((data.goals ?? []).findIndex((item) => item.id === goal.id));
</script>

<Frame {id} title="Goals" icon="goals" opens="goals" onopen={() => onview?.("goals")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if data.goals && !data.goals.length}<p class="note">No goals yet.</p>
  {:else if hero}
    <div class="board">
      <div class="hero" style:--tone={toneOf(hero)}>
        <b class="num">{goalPercent(hero)}<small>%</small></b>
        <span class="name">{hero.title}</span>
        {#if measureLine(hero) || daysShort(hero.days_left)}
          <span class="cap">{[measureLine(hero), daysShort(hero.days_left)].filter(Boolean).join(", ")}</span>
        {/if}
        <span class="bar" aria-hidden="true"><i style:width={`${goalPercent(hero)}%`}></i></span>
      </div>
      {#if rest.length}
        <ul class="subs">
          {#each rest as goal (goal.id)}
            <li style:--tone={toneOf(goal)}>
              <b class="num">{goalPercent(goal)}<small>%</small></b>
              <span class="cap one">{goal.title}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</Frame>

<style>
  .note {
    margin: auto 0;
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  .board {
    flex: 1;
    display: grid;
    gap: 12px;
  }
  .hero {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .num {
    color: var(--tile-ink);
    font-family: var(--tile-number-font);
    font-size: clamp(36px, 15cqi, 56px);
    font-weight: var(--tile-number-weight);
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .num small {
    margin-left: 1px;
    font-size: 0.5em;
    letter-spacing: 0;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 600 var(--fs-subheading) / 1.3 var(--font-ui);
  }
  .cap {
    color: var(--tile-muted);
    font-size: var(--fs-label);
    line-height: 1.35;
  }
  .one {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bar {
    display: flex;
    height: 6px;
    margin-top: auto;
    overflow: hidden;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .bar i {
    border-radius: inherit;
    background: var(--tone);
  }
  /* Small: the hero alone. */
  .subs {
    display: none;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .subs li {
    display: grid;
    align-content: space-between;
    gap: 6px;
    min-width: 0;
    padding: 12px;
    border-radius: var(--tile-inner-radius);
    background: var(--tile-well);
  }
  .subs .num {
    font-size: 24px;
  }
  /* Medium: the others as sub-tiles beside the hero. */
  @container look (min-width: 300px) {
    .board {
      grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
    }
    .subs {
      display: grid;
      gap: 8px;
    }
  }
  /* Large: the sub-tiles side by side under the hero's height. */
  @container look (min-width: 540px) {
    .board {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 16px;
    }
    .subs {
      grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    }
    .subs .num {
      font-size: 30px;
    }
  }
</style>
