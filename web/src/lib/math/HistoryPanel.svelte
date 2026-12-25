<script lang="ts">
  import type { SprintHistory } from "./api";
  import type { MathSettings } from "./settings";
  import Spark from "./Spark.svelte";
  import { clock, trend } from "./sprint";

  /** Sprints at the current length and kind: the daily streak, the trend and the last runs. */
  let { history, settings, error = "" }: { history: SprintHistory | null; settings: MathSettings; error?: string } = $props();
  const runs = $derived(
    (history?.sprints ?? [])
      .filter((run) => run.mode === settings.mode && run.duration_s === settings.duration_s)
      .sort((a, b) => a.finished_at.localeCompare(b.finished_at)),
  );
  const shape = $derived(trend(runs.map((run) => run.score)));

  function when(at: string) {
    const date = new Date(at);
    const today = new Date();
    const days = Math.round((new Date(today.toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86_400_000);
    const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return days === 0 ? `Today ${time}` : days === 1 ? `Yesterday ${time}` : date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  }
</script>

{#if error}<p class="error-banner" role="alert">{error}</p>{/if}
{#if runs.length}
  <Spark values={runs.map((run) => run.score)} w={400} h={90} label="Sprint score trend" />
  <ul aria-label="Recent sprints">
    {#if history?.streak_days}<li data-streak={history.streak_days}><span>Days in a row</span><b>{history.streak_days}</b></li>{/if}
    <li><span>Best in {clock(settings.duration_s)}</span><b>{shape.best}</b></li>
    {#each runs.slice(-8).reverse() as run (run.id)}
      <li><span>{when(run.finished_at)}</span>{#if run.mode === "mc" && run.wrong}<small>{run.wrong} wrong</small>{/if}<b>{run.score}</b></li>
    {/each}
  </ul>
{:else if history}<p>No {clock(settings.duration_s)} sprints yet.</p>{/if}

<style>
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 40px;
    border-top: 1px solid var(--hairline);
    color: var(--muted);
    font-size: var(--fs-control);
    font-variant-numeric: tabular-nums;
  }
  li span {
    flex: 1;
  }
  small {
    font-size: var(--fs-label);
  }
  b {
    color: var(--ink);
    font-weight: 500;
  }
</style>
