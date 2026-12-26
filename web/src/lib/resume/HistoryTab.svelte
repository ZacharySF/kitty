<script lang="ts">
  import { ask } from "./api";
  import type { Desk } from "./desk.svelte";
  import { count } from "./parts";
  import type { Moment } from "./types";

  /** Every resume as it was at each export and at the start of each session. */
  let { desk }: { desk: Desk } = $props();
  let past = $state.raw<Moment[] | null>(null);
  $effect(() => {
    void desk.mark;
    void desk.unsaved.length;
    ask<{ past: Moment[] }>("history").then((found) => (past = found.past), (error) => desk.warn(error));
  });
  const day = (when: string) => new Date(when).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const hour = (when: string) => new Date(when).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
</script>

<div class="history">
  {#if past && !past.length}<p>Nothing yet. A copy is kept at every export.</p>{/if}
  {#each past ?? [] as one, i (one.id)}
    {#if !i || day(past![i - 1].when) !== day(one.when)}<h2>{day(one.when)}</h2>{/if}
    <div class="moment">
      <time datetime={one.when}>{hour(one.when)}</time><span>{one.label}</span>
      {#if one.lines}<button type="button" class="button" title={`${count(one.lines, "line")} different`} onclick={() => void desk.restore(one.id)}>Restore</button>{:else}<small>same as now</small>{/if}
    </div>
  {/each}
</div>

<style>
  .history {
    padding: 18px 20px 48px;
  }
  h2 {
    margin: 22px 0 4px;
    font-size: calc(var(--fs-control) + 4px);
    font-weight: 650;
  }
  h2:first-child {
    margin-top: 0;
  }
  .moment {
    display: grid;
    grid-template-columns: 76px minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    min-height: 42px;
  }
  time,
  small,
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
</style>
