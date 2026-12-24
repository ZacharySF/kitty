<script lang="ts">
  import { api } from "../../api";
  import { studyTimer } from "../../studyTimer.svelte";
  import { midnight } from "../../upNext";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** Today's study time, the week it belongs to, and one press to start. */
  let { card, revision, onview }: CardProps = $props();
  type Stats = { today: string; today_seconds: number; week_seconds: number; daily_streak: number; days: { date: string; seconds: number }[] };
  let stats = $state<Stats | null>(null);
  let error = $state("");
  $effect(() => studyTimer.use());
  /** The timer is asked for every few seconds; only a finished phase changes the numbers. */
  const finished = $derived(studyTimer.result?.timer.completed_phase_id);
  $effect(() => {
    void revision;
    void finished;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    api<{ stats: Stats }>(`/study?${new URLSearchParams({ timezone })}`).then(({ stats: next }) => { stats = next; error = ""; }, (cause) => (error = (cause as Error).message));
  });
  const idle = $derived(studyTimer.result?.timer.status === "idle");
  const amount = (seconds: number) => { const minutes = Math.round(seconds / 60); return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`; };
  /** The last seven days, today last. */
  const week = $derived.by(() => {
    const today = midnight(Date.now());
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(today);
      day.setDate(day.getDate() - 6 + index);
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
      return { key, letter: day.toLocaleDateString([], { weekday: "narrow" }), seconds: stats?.days.find((item) => item.date === key)?.seconds ?? 0 };
    });
  });
  const most = $derived(Math.max(1, ...week.map((day) => day.seconds)));
</script>

<HomeCard {card} note={stats && stats.daily_streak > 1 ? `${stats.daily_streak} days in a row` : ""} {error} onopen={() => onview("study")}>
  {#if stats}
    <p class="figure">{amount(stats.today_seconds)}</p>
    <div class="week" role="img" aria-label={`${amount(stats.week_seconds)} this week`}>
      {#each week as day (day.key)}<span class:today={day.key === stats.today}><i style:height={`${Math.max(4, (day.seconds / most) * 100)}%`} class:none={!day.seconds}></i>{day.letter}</span>{/each}
    </div>
  {/if}
  <div class="foot">
    {#if idle}<button class="button" disabled={studyTimer.busy || studyTimer.offline} onclick={() => studyTimer.act("start")}>Start focus</button>
    {:else if studyTimer.result}<button class="button" onclick={() => onview("study")}>{studyTimer.phase} · {studyTimer.clock}</button>{/if}
  </div>
</HomeCard>

<style>
  .week {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    flex: 1;
    gap: 6px;
    min-height: 56px;
  }
  .week span {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    gap: 5px;
    color: var(--subtle);
    font-size: var(--fs-chrome);
    line-height: 1;
  }
  .week .today {
    color: var(--ink);
  }
  .week i {
    width: 100%;
    background: var(--tone);
    mask: var(--dither-half);
  }
  .week .today i {
    mask: none;
  }
  .week i.none {
    background: color-mix(in srgb, var(--ink) 40%, transparent);
  }
</style>
