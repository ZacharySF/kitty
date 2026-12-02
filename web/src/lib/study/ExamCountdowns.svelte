<script lang="ts">
  import { blockMinutes, daysBetween, formatDay, hoursMinutes, toneOf } from "./planning";
  import type { Item, Workspace } from "./types";

  /**
   * Days left to each upcoming exam. `tiles`: big counts in a row of three with blocks done
   * (Timeline). `rail`: a stacked list with minutes studied of planned (Agenda's side rail).
   * The title opens the exam in the edit drawer.
   */
  let { data, exams, layout, onedit }: {
    data: Workspace;
    exams: Item[];
    layout: "tiles" | "rail";
    onedit: (exam: Item) => void;
  } = $props();

  const today = $derived(data.stats.today);
  const date = (exam: Item) => formatDay(exam.exam_date!, { weekday: "short", month: "short", day: "numeric" });
</script>

<section class={layout} aria-label="Exam countdowns">
  {#each exams as exam (exam.id)}
    {@const blocks = data.plans.filter((block) => block.exam_id === exam.id)}
    {@const left = daysBetween(today, exam.exam_date!)}
    <article style:--tone={toneOf(data, exam.subject_id)}>
      {#if layout === "tiles"}
        {@const done = blocks.filter((block) => block.done).length}
        <div class="count"><strong class:soon={left <= 7}>{left}</strong><span>{left === 1 ? "day" : "days"}</span></div>
        <div class="about">
          <button type="button" class="title" aria-label={`Edit exam ${exam.title}`} onclick={() => onedit(exam)}>{exam.title}</button>
          <span class="muted">{date(exam)}</span>
          <div class="bar" role="img" aria-label={`${done} of ${blocks.length} blocks done`}>
            <i style:transform={`scaleX(${blocks.length ? done / blocks.length : 0})`}></i>
          </div>
          <span class="num muted">{done}/{blocks.length} blocks</span>
        </div>
      {:else}
        {@const planned = blocks.reduce((sum, block) => sum + blockMinutes(block), 0)}
        {@const studied = blocks.filter((block) => block.done).reduce((sum, block) => sum + blockMinutes(block), 0)}
        <strong class="num" class:soon={left <= 7}>{left}<small>d</small></strong>
        <div class="about">
          <button type="button" class="title" aria-label={`Edit exam ${exam.title}`} onclick={() => onedit(exam)}>{exam.title}</button>
          <span class="muted">{date(exam)}</span>
          <span class="bar" role="img" aria-label={`${hoursMinutes(studied)} of ${hoursMinutes(planned)} studied`}>
            <i style:transform={`scaleX(${planned ? studied / planned : 0})`}></i>
          </span>
          <span class="num muted small">{hoursMinutes(studied)} of {hoursMinutes(planned)}</span>
        </div>
      {/if}
    </article>
  {/each}
</section>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    row-gap: 14px;
    padding: 0 20px 18px;
  }
  .tiles article {
    display: flex;
    gap: 16px;
    align-items: center;
    min-width: 0;
    padding: 4px 20px;
    border-left: 1px solid var(--hairline);
  }
  .tiles article:nth-child(3n + 1) {
    padding-left: 0;
    border-left: 0;
  }
  @container (max-width: 720px) {
    .tiles {
      grid-template-columns: minmax(0, 1fr);
    }
    .tiles article {
      padding: 12px 0 0;
      border-top: 1px solid var(--hairline);
      border-left: 0;
    }
    .tiles article:first-child {
      padding-top: 0;
      border-top: 0;
    }
  }
  .count {
    display: grid;
    justify-items: center;
    min-width: 54px;
  }
  .count strong {
    font: 600 42px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .soon {
    color: var(--warning);
  }
  .count span {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .about {
    display: grid;
    flex: 1;
    gap: 3px;
    min-width: 0;
    font-size: var(--fs-label);
  }
  .title {
    justify-self: start;
    max-width: 100%;
    padding: 0;
    overflow: hidden;
    border: 0;
    background: none;
    color: var(--ink);
    font: 600 14px var(--font-ui);
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title:hover {
    text-decoration: underline;
    text-decoration-color: var(--tone);
  }
  .muted {
    color: var(--muted);
  }
  .num {
    font-variant-numeric: tabular-nums;
  }
  .bar {
    display: block;
    height: 4px;
    margin-top: 4px;
    overflow: hidden;
    border-radius: var(--r-control);
    background: color-mix(in srgb, var(--ink) 10%, transparent);
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--tone);
    transform-origin: left;
  }
  .rail {
    display: grid;
  }
  .rail article {
    display: flex;
    gap: 14px;
    padding: 14px 20px;
    border-top: 1px solid var(--hairline);
  }
  .rail strong {
    min-width: 50px;
    font: 600 30px/1 var(--font-ui);
  }
  .rail strong small {
    margin-left: 1px;
    color: var(--muted);
    font-size: var(--fs-label);
    font-weight: 400;
  }
  .small {
    font-size: var(--fs-chrome);
  }
</style>
