<script lang="ts">
  import { fade } from "svelte/transition";
  import { prefersReducedMotion } from "../appearance";
  import ClassCards from "./ClassCards.svelte";
  import FocusPanel from "./FocusPanel.svelte";
  import { dueWords, hoursMinutes, weekDays } from "./planning";
  import TodoList from "./TodoList.svelte";
  import type { Collection, Item, Workspace } from "./types";
  import WeekChart from "./WeekChart.svelte";

  /** Study's Today: the classes, or the timer while it runs; beside them what is to do and how the week went. */
  let { data, subjectId, exams, remaining, clock, total, disabled, change, onaction, onstart, onpick, onedit, ondelete, oncreate }: {
    data: Workspace;
    subjectId: string;
    /** The exams still to come of the chosen class, or of all. */
    exams: Item[];
    remaining: number;
    clock: string;
    total: number;
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    onaction: (action: string) => void;
    onstart: (subject: Item) => void;
    onpick: (id: string) => void;
    onedit: (kind: Collection, item?: Item, defaults?: Partial<Item>) => void;
    ondelete: (kind: Collection, item: Item) => Promise<boolean>;
    oncreate: (kind: Collection, fields: Record<string, unknown>) => Promise<boolean>;
  } = $props();

  const running = $derived(data.timer.status !== "idle");
  const week = $derived(weekDays(data.stats.days, data.stats.week_start, subjectId));
  const studied = $derived(Math.round(week.reduce((sum, day) => sum + day.seconds, 0) / 60));
  let todo = $state<ReturnType<typeof TodoList>>();
  export function addTask() {
    todo?.addTask();
  }
</script>

{#if !running && !data.subjects.length && !data.tasks.length}
  <ClassCards {data} {subjectId} {disabled} {onpick} {onstart} {onedit} {ondelete} {oncreate} />
{:else}
  <div class="today" class:running>
    <div class="left">
      {#key running}
        <div class="swap" in:fade={{ duration: prefersReducedMotion() ? 0 : 220 }}>
          {#if running}<FocusPanel {data} {remaining} {clock} {total} {disabled} {onaction} />
          {:else}<ClassCards {data} {subjectId} {disabled} {onpick} {onstart} {onedit} {ondelete} {oncreate} />{/if}
        </div>
      {/key}
    </div>
    <div class="right">
      <TodoList bind:this={todo} {data} {subjectId} {disabled} {change} {oncreate} {onedit} />
      <section aria-labelledby="study-week">
        <div class="head"><h2 id="study-week">This week</h2><span>{hoursMinutes(studied)}</span></div>
        <WeekChart {data} days={week} />
      </section>
      {#if subjectId && exams.length}
        <section aria-labelledby="study-exams">
          <h2 id="study-exams">Exams</h2>
          {#each exams as exam (exam.id)}
            <button type="button" class="exam" onclick={() => onedit("exams", exam)}><span>{exam.title}</span><small>{dueWords(exam.exam_date!, data.stats.today)}</small></button>
          {/each}
        </section>
      {/if}
    </div>
  </div>
{/if}

<style>
  .today {
    display: grid;
    grid-template-columns: minmax(0, 1.55fr) minmax(340px, 1fr);
    height: 100%;
  }
  .running {
    grid-template-columns: minmax(400px, 0.9fr) minmax(0, 1fr);
  }
  .left,
  .right {
    min-width: 0;
    min-height: 0;
    padding: 26px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .right {
    display: grid;
    align-content: start;
    grid-template-columns: minmax(0, 1fr);
    gap: 32px;
    border-left: 1px solid var(--hairline);
  }
  .running .left {
    padding: 14px 0 14px 14px;
  }
  .running .right {
    padding-inline: 32px;
    border-left: 0;
  }
  .running .swap {
    height: 100%;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
  }
  .head span {
    color: var(--muted);
    font-size: 14px;
    font-variant-numeric: tabular-nums;
  }
  h2 {
    margin: 0;
    font: 600 15px / 1.3 var(--font-ui);
  }
  .exam {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 0;
    border-bottom: 1px solid var(--hairline);
    background: none;
    text-align: left;
  }
  .exam:last-child {
    border-bottom: 0;
  }
  .exam span {
    min-width: 0;
    overflow: hidden;
    font-size: 15px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .exam small {
    flex: none;
    color: var(--muted);
    font-size: 13px;
  }
  /* A narrow page is one column, the timer or the classes first. */
  @container study (max-width: 860px) {
    .today,
    .running {
      grid-template-columns: minmax(0, 1fr);
      height: auto;
    }
    .left,
    .right {
      overflow: visible;
    }
    .right {
      padding-top: 4px;
      border-left: 0;
    }
    .running .left {
      padding: 14px;
    }
  }
  @media (max-width: 760px) {
    .left,
    .right,
    .running .right {
      padding-inline: 14px;
    }
    .left {
      padding-block: 14px;
    }
    .running .right {
      padding-top: 10px;
    }
  }
</style>
