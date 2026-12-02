<script lang="ts">
  import type { Snippet } from "svelte";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import Select from "../ui/Select.svelte";
  import ExamCountdowns from "./ExamCountdowns.svelte";
  import Glyph from "./Glyph.svelte";
  import {
    HEAVY_MINUTES, addDays, blockDay, blockMinutes, dayLoad, formatDay, hoursMinutes, localTime, nextBlock, relativeDay, returnTitle,
    returnsOn, shortDay, subjectOf, toneOf, type PlanActions,
  } from "./planning";
  import type { Guide, Item, Workspace } from "./types";

  /**
   * Agenda: the next two weeks as a planner list per day (exams, blocks, returns graded in
   * place), filtered by subject, beside a rail of exam countdowns and each day's planned load.
   * Blocks drag onto another day; their ⋯ moves them a day without a mouse.
   */
  let { data, exams, returns, actions, layout, create }: {
    data: Workspace;
    exams: Item[];
    returns: Guide[];
    actions: PlanActions;
    /** The agenda header's layout toggle. */
    layout: Snippet;
    /** The rail header's Add exam and ⋯. */
    create: Snippet;
  } = $props();

  const DAYS = 14;
  const today = $derived(data.stats.today);
  const dates = $derived(Array.from({ length: DAYS }, (_, index) => addDays(today, index)));
  let subject = $state("all");
  const keep = (id: number | null | undefined) => subject === "all" || String(id ?? "") === subject;
  const filters = $derived([
    { value: "all", label: "All" },
    ...data.subjects.filter((item) => data.plans.some((block) => block.subject_id === item.id) || data.exams.some((exam) => exam.subject_id === item.id))
      .map((item) => ({ value: String(item.id), label: item.name ?? "", color: item.color })),
  ]);
  const first = $derived(nextBlock(data.plans, today));
  const loads = $derived(dates.map((date) => dayLoad(data.plans, date)));
  const peak = $derived(Math.max(HEAVY_MINUTES, ...loads));
  const name = (id: number | null | undefined) => subjectOf(data, id)?.name ?? "";
  const loadLabel = (minutes: number) => `${hoursMinutes(minutes)} planned${minutes > HEAVY_MINUTES ? ", heavy day" : ""}`;

  let dragging = $state<number | null>(null);
  let over = $state<string | null>(null);
  function drop(date: string) {
    const moving = data.plans.find((item) => item.id === dragging);
    dragging = null;
    over = null;
    if (moving && blockDay(moving) !== date) actions.onmove(moving, date);
  }
</script>

<div class="view">
  <section class="agenda" aria-label="Agenda">
    <header class="head">
      <h3>Agenda</h3>
      <span class="grow"></span>
      <Select label="Subject" bind:value={subject} options={filters} />
      {@render layout()}
    </header>
    <div class="days">
      {#each dates as date, index (date)}
        {@const blocks = data.plans.filter((block) => blockDay(block) === date && keep(block.subject_id)).sort((a, b) => a.start!.localeCompare(b.start!))}
        {@const tests = data.exams.filter((exam) => exam.exam_date === date && keep(exam.subject_id))}
        {@const due = returnsOn(returns, date, today).filter((guide) => keep(guide.subject_id))}
        {@const load = loads[index]}
        {#if blocks.length || tests.length || due.length}
          <section class="day" class:over={over === date} aria-label={shortDay(date)}
            ondragover={(event) => { if (dragging !== null) { event.preventDefault(); over = date; } }}
            ondragleave={(event) => { if (over === date && !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node)) over = null; }}
            ondrop={(event) => { event.preventDefault(); drop(date); }}>
            <h4 aria-label={`${relativeDay(date, today)}${load ? `, ${loadLabel(load)}` : ""}`}>
              <span>{relativeDay(date, today)}</span>
              {#if relativeDay(date, today) !== shortDay(date)}<span class="muted">{shortDay(date)}</span>{/if}
              <span class="grow"></span>
              {#if load}<span class="num load" class:heavy={load > HEAVY_MINUTES} title={load > HEAVY_MINUTES ? "Heavy day" : "Planned"}>{hoursMinutes(load)}</span>{/if}
            </h4>
            <ul>
              {#each tests as exam (exam.id)}
                <li class="exam" style:--tone={toneOf(data, exam.subject_id)}>
                  <span class="time"><Glyph name="flag" size={13} /></span>
                  <i class="bar"></i>
                  <b class="title">{exam.title}</b>
                  <span class="code">{name(exam.subject_id)}</span>
                  <span></span>
                  <span class="end"></span>
                </li>
              {/each}
              {#each blocks as block (block.id)}
                <li style:--tone={toneOf(data, block.subject_id)} class:done={block.done} class:dragging={dragging === block.id}
                  draggable={!actions.disabled}
                  ondragstart={(event) => { dragging = block.id; event.dataTransfer?.setData("text/plain", String(block.id)); }}
                  ondragend={() => { dragging = null; over = null; }}>
                  <span class="time num">{localTime(block.start!, block.timezone || "UTC")}</span>
                  <i class="bar"></i>
                  <span class="title">{block.title}</span>
                  <span class="code">{name(block.subject_id)}</span>
                  <span class="num muted">{blockMinutes(block)}m</span>
                  <span class="end">
                    {#if block.id === first?.id}
                      <button type="button" class="pill primary" onclick={() => actions.onstart(block)}><Glyph name="play" size={11} />Start</button>
                    {/if}
                    <button type="button" class="check" role="checkbox" aria-checked={Boolean(block.done)} aria-label={`Done: ${block.title}`}
                      disabled={actions.disabled} onclick={() => actions.ontoggle(block)}>
                      {#if block.done}<Glyph name="check" size={12} />{/if}
                    </button>
                    <OverflowMenu label={`More for ${block.title}`} items={[
                      { label: "Move to previous day", disabled: actions.disabled || date <= today, onselect: () => actions.onmove(block, addDays(date, -1)) },
                      { label: "Move to next day", disabled: actions.disabled, onselect: () => actions.onmove(block, addDays(date, 1)) },
                      { separator: true },
                      { label: "Add to calendar", disabled: actions.disabled, onselect: () => actions.onexport(block) },
                      { label: "Delete block", danger: true, disabled: actions.disabled, onselect: () => actions.ondelete(block) },
                    ]} />
                  </span>
                </li>
              {/each}
              {#each due as guide (guide.id)}
                <li class="return" style:--tone={toneOf(data, guide.subject_id)}>
                  <span class="time"><Glyph name="petal" size={13} /></span>
                  <i class="bar"></i>
                  <button type="button" class="title open" onclick={() => actions.onopen(guide)}>{returnTitle(guide)}</button>
                  <span class="code">{name(guide.subject_id)}</span>
                  <span class="muted">{guide.state.next_review < today ? "Late" : "Return"}</span>
                  <span class="end">
                    {#if guide.state.next_review <= today}
                      <button type="button" class="pill" disabled={actions.disabled} onclick={() => actions.ongrade(guide, "recalled")}>Recalled</button>
                      <button type="button" class="pill" disabled={actions.disabled} onclick={() => actions.ongrade(guide, "shaky")}>Shaky</button>
                    {/if}
                  </span>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
      {/each}
    </div>
  </section>

  <aside class="side" aria-label="Exams">
    <header class="head">
      <h3>Exams</h3>
      <span class="grow"></span>
      {@render create()}
    </header>
    <ExamCountdowns {data} {exams} layout="rail" onedit={actions.onedit} />
    <section class="spark" aria-label="Next 14 days">
      <h4>Next 14 days</h4>
      <div class="bars">
        {#each dates as date, index (date)}
          {@const load = loads[index]}
          <span class:heavy={load > HEAVY_MINUTES} class:exam={data.exams.some((exam) => exam.exam_date === date)} role="img"
            aria-label={`${shortDay(date)}: ${loadLabel(load)}`} title={`${shortDay(date)}: ${hoursMinutes(load)}`}>
            <i style:transform={`scaleY(${load / peak})`}></i>
            <small>{formatDay(date, { weekday: "narrow" })}</small>
          </span>
        {/each}
      </div>
    </section>
  </aside>
</div>

<style>
  .view {
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(260px, 30%, 340px);
    min-width: 0;
    color: var(--ink);
  }
  .side {
    display: grid;
    align-content: start;
    border-left: 1px solid var(--hairline);
  }
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: var(--control-h-lg);
    padding: 14px 20px;
  }
  .view h3 {
    margin: 0;
    font: 600 var(--fs-heading) var(--font-ui);
  }
  .grow {
    flex: 1;
  }
  .muted {
    color: var(--muted);
  }
  .num {
    font-variant-numeric: tabular-nums;
  }
  .days {
    display: grid;
    align-content: start;
    max-height: 680px;
    overflow-y: auto;
    padding: 0 20px 12px;
  }
  .day {
    padding: 10px 0 6px;
    border-top: 1px solid var(--hairline);
  }
  .day.over {
    background: color-mix(in srgb, var(--accent) 8%, transparent);
  }
  .day h4 {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin: 0 0 4px;
    font: 600 var(--fs-subheading) var(--font-ui);
  }
  .day h4 .muted {
    font-weight: 400;
    font-size: var(--fs-label);
  }
  .load {
    color: var(--muted);
    font-size: var(--fs-chrome);
    font-weight: 400;
  }
  .load.heavy {
    color: var(--warning);
    font-weight: 600;
  }
  .day ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .day li {
    display: grid;
    grid-template-columns: 44px 3px minmax(0, 1fr) 84px 40px 150px;
    align-items: center;
    gap: 10px;
    min-height: 36px;
    font-size: var(--fs-control);
  }
  .day li[draggable="true"] {
    cursor: grab;
  }
  .day li.dragging {
    opacity: 0.4;
  }
  .time {
    display: flex;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .exam .time,
  .return .time {
    color: var(--tone);
  }
  .bar {
    align-self: stretch;
    margin: 6px 0;
    border-radius: var(--r-control);
    background: var(--tone);
  }
  .return .bar {
    border-left: 2px dotted var(--tone);
    background: none;
  }
  .exam {
    margin: 2px -8px;
    padding: 0 8px;
    border-radius: var(--r-item);
    background: color-mix(in srgb, var(--tone) 14%, transparent);
  }
  .title {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  b.title {
    font-weight: 600;
  }
  .open {
    justify-self: start;
    max-width: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    text-align: left;
  }
  .open:hover {
    text-decoration: underline;
  }
  li.done .title {
    color: var(--muted);
  }
  .code {
    overflow: hidden;
    color: var(--muted);
    font-size: var(--fs-chrome);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .end {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }
  .check {
    display: grid;
    flex: none;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1.5px solid var(--border);
    border-radius: var(--r-control);
    background: transparent;
    color: var(--surface);
  }
  .check[aria-checked="true"] {
    border-color: var(--tone);
    background: var(--tone);
  }
  .spark {
    padding: 14px 20px 18px;
    border-top: 1px solid var(--hairline);
  }
  .spark h4 {
    margin: 0 0 10px;
    font: 600 var(--fs-label) var(--font-ui);
  }
  .bars {
    display: grid;
    grid-template-columns: repeat(14, 1fr);
    gap: 4px;
    height: 74px;
  }
  .bars span {
    display: grid;
    grid-template-rows: 1fr auto;
    gap: 4px;
  }
  .bars i {
    border-radius: 3px 3px 0 0;
    background: color-mix(in srgb, var(--ink) 28%, transparent);
    transform-origin: bottom;
  }
  .bars .heavy i {
    background: var(--warning);
  }
  .bars small {
    color: var(--muted);
    font-size: var(--fs-chrome);
    text-align: center;
  }
  .bars .exam small {
    color: var(--ink);
    font-weight: 600;
  }
  @container (max-width: 900px) {
    .view {
      grid-template-columns: minmax(0, 1fr);
    }
    .side {
      border-top: 1px solid var(--hairline);
      border-left: 0;
    }
    .days {
      max-height: none;
    }
  }
  @container (max-width: 720px) {
    .head,
    .days,
    .spark {
      padding-inline: 12px;
    }
    .head {
      flex-wrap: wrap;
    }
    .day li {
      grid-template-columns: 40px 3px minmax(0, 1fr) auto auto;
      gap: 8px;
    }
    .day li .code {
      display: none;
    }
  }
</style>
