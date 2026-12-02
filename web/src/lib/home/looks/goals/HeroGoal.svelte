<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import { loadGoals } from "./load.svelte";
  import { daysShort, goalPercent, goalSteps, goalTone, measureLine } from "./view";

  /**
   * One hero goal (the first) as a clock-sized mono figure over a tick per step of its measure
   * (12 of 30 applications), the others beside it with thin bars, or under it as chips once the
   * tile is large. Small: the hero alone.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadGoals(() => revision);
  const hero = $derived(data.goals?.[0]);
  const rest = $derived(data.goals?.slice(1) ?? []);
  const steps = $derived(hero ? goalSteps(hero) : { count: 0, done: 0 });
</script>

<Frame {id} title="Goals" icon="goals" opens="goals" onopen={() => onview?.("goals")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if data.goals && !data.goals.length}<p class="note">No goals yet.</p>
  {:else if hero}
    <div class="board" style:--tone={goalTone(0)}>
      <div class="hero">
        <span class="name">{hero.title}</span>
        <div class="figure">
          <b class="num">{goalPercent(hero)}<small>%</small></b>
          {#if daysShort(hero.days_left)}<span class="days">{daysShort(hero.days_left)}</span>{/if}
        </div>
        <span class="ticks" aria-hidden="true">
          {#each { length: steps.count } as _, index (index)}<i class:on={index < steps.done}></i>{/each}
        </span>
        {#if measureLine(hero)}<span class="measure">{measureLine(hero)}</span>{/if}
      </div>
      {#if rest.length}
        <ul class="others">
          {#each rest as goal, index (goal.id)}
            <li style:--tone={goalTone(index + 1)}>
              <span class="line"><span class="one">{goal.title}</span><b>{goalPercent(goal)}%</b></span>
              <span class="thin" aria-hidden="true"><i style:width={`${goalPercent(goal)}%`}></i></span>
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
    gap: 16px;
  }
  .hero {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .figure {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .num {
    color: color-mix(in oklab, var(--tone) 75%, var(--tile-ink));
    font: 500 clamp(44px, 17cqi, 84px) / 1 var(--font-code);
    letter-spacing: -0.04em;
    font-variant-numeric: tabular-nums;
  }
  .num small {
    margin-left: 2px;
    font-size: 0.42em;
    letter-spacing: 0;
  }
  .days,
  .measure {
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .days {
    display: none;
  }
  .ticks {
    display: flex;
    gap: 3px;
    height: 14px;
    margin-top: auto;
  }
  .ticks i {
    flex: 1;
    border-radius: 999px;
    background: color-mix(in srgb, var(--tone) 22%, var(--tile-well));
  }
  .ticks i.on {
    background: var(--tone);
  }
  .measure {
    display: none;
  }
  .others {
    display: none;
    align-content: end;
    gap: 12px;
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .others li {
    display: grid;
    gap: 5px;
    font-size: var(--fs-label);
  }
  .line {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .line b {
    font-variant-numeric: tabular-nums;
  }
  .one {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .thin {
    display: flex;
    height: 6px;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--tone) 22%, var(--tile-well));
  }
  .thin i {
    border-radius: inherit;
    background: var(--tone);
  }
  /* Medium: the others beside the hero, each a thin bar. */
  @container look (min-width: 300px) {
    .board {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    .others {
      display: grid;
    }
  }
  /* Large: the hero across the tile with its days left and measure, the others as chips under it. */
  @container look (min-width: 540px) {
    .board {
      grid-template-columns: none;
    }
    .name {
      color: var(--tile-ink);
      font: 600 var(--fs-heading) / 1.3 var(--font-ui);
    }
    .days,
    .measure {
      display: block;
    }
    .ticks {
      height: 22px;
    }
    .others {
      grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
      gap: 8px;
    }
    .others li {
      gap: 2px;
      padding: 9px 12px;
      border-radius: var(--tile-inner-radius);
      background: color-mix(in srgb, var(--tone) 20%, var(--tile-well));
    }
    .line {
      flex-direction: column-reverse;
      gap: 2px;
    }
    .line b {
      font: 700 17px / 1.1 var(--font-ui);
    }
    .thin {
      display: none;
    }
  }
</style>
