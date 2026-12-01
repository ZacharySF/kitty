<script lang="ts">
  import type { Snippet } from "svelte";
  import EmptyState from "../EmptyState.svelte";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import ExamCountdowns from "./ExamCountdowns.svelte";
  import Glyph from "./Glyph.svelte";
  import {
    HEAVY_MINUTES, RETURN_LADDER, addDays, blockDay, blockMinutes, dayLoad, daysBetween, formatDay, hoursMinutes, localTime, nextBlock,
    returnTitle, returnsOn, shortDay, toneOf, type PlanActions,
  } from "./planning";
  import type { Guide, Item, Workspace } from "./types";

  /**
   * Timeline: countdown tiles over a two-week Gantt with one row per exam, a spaced-returns row
   * and each day's planned minutes. A picked block or return drives the bar below: mark done,
   * start, grade. Blocks drag to another day of their row, or move with Alt + ←/→.
   */
  let { data, exams, returns, actions, tools }: {
    data: Workspace;
    exams: Item[];
    returns: Guide[];
    actions: PlanActions;
    /** The header's controls: layout toggle, Add exam and ⋯. */
    tools: Snippet;
  } = $props();

  const today = $derived(data.stats.today);
  let width = $state(0);
  // A week fits a phone; two weeks the rest.
  const span = $derived(width && width < 720 ? 7 : 14);
  let start = $state<string | null>(null);
  const from = $derived(start ?? today);
  const dates = $derived(Array.from({ length: span }, (_, index) => addDays(from, index)));
  const weekend = (date: string) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
  const dayMonth = (date: string) => formatDay(date, { month: "short", day: "numeric" });
  const time = (block: Item) => localTime(block.start!, block.timezone || "UTC");
  /** A generated block's title only repeats its row's exam ("Study: Calc II"), so it shows its time. */
  const blockLabel = (block: Item, exam: Item | null) => (exam && block.title === `Study: ${exam.title}` ? time(block) : block.title);

  type Lane = { key: string; exam: Item | null; title: string; byDay: Map<string, Item[]> };
  const lanes = $derived.by(() => {
    const ids = new Set(exams.map((exam) => exam.id));
    const group = (blocks: Item[]) => {
      const days = new Map<string, Item[]>();
      for (const block of [...blocks].sort((a, b) => a.start!.localeCompare(b.start!))) days.set(blockDay(block), [...(days.get(blockDay(block)) ?? []), block]);
      return days;
    };
    const list: Lane[] = exams.map((exam) => ({ key: String(exam.id), exam, title: exam.title ?? "", byDay: group(data.plans.filter((block) => block.exam_id === exam.id)) }));
    // Blocks of no upcoming exam keep a row while any of them is in view.
    const other = data.plans.filter((block) => !ids.has(block.exam_id ?? Number.NaN));
    if (other.some((block) => dates.includes(blockDay(block)))) list.push({ key: "other", exam: null, title: "Other blocks", byDay: group(other) });
    return list;
  });
  const laneOf = (block: Item) => (exams.some((exam) => exam.id === block.exam_id) ? String(block.exam_id) : "other");

  type Pick = { kind: "block"; id: number } | { kind: "return"; id: string };
  let picked = $state<Pick | null>(null);
  // Until something is picked, the bar offers the next block to do.
  const block = $derived(picked ? (picked.kind === "block" ? data.plans.find((item) => item.id === picked!.id) : undefined) : nextBlock(data.plans, today));
  const guide = $derived(picked?.kind === "return" ? returns.find((item) => item.id === picked!.id) : undefined);

  let dragging = $state<number | null>(null);
  let over = $state<string | null>(null);
  function drop(lane: string, date: string) {
    const moving = data.plans.find((item) => item.id === dragging);
    dragging = null;
    over = null;
    if (moving && laneOf(moving) === lane && blockDay(moving) !== date) {
      picked = { kind: "block", id: moving.id };
      actions.onmove(moving, date);
    }
  }
  function nudge(event: KeyboardEvent, moving: Item) {
    if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight") || actions.disabled) return;
    event.preventDefault();
    picked = { kind: "block", id: moving.id };
    actions.onmove(moving, addDays(blockDay(moving), event.key === "ArrowLeft" ? -1 : 1));
  }
  const dueLabel = (item: Guide) => {
    const days = daysBetween(today, item.state.next_review);
    return days < 0 ? `${-days}d late` : days === 0 ? "Due today" : `Next ${shortDay(item.state.next_review)}`;
  };
</script>

<section class="view" aria-label="Timeline to exams" bind:clientWidth={width} style:--span={span}>
  <header class="head">
    <h3>Exams</h3>
    <span class="grow"></span>
    {@render tools()}
  </header>

  {#if exams.length}
    <ExamCountdowns {data} {exams} layout="tiles" onedit={actions.onedit} />
  {:else}
    <div class="empty"><EmptyState level={3} title="No exams ahead"><p>Add an exam to start its countdown.</p></EmptyState></div>
  {/if}

  <div class="group-head">
    <h3>Study blocks</h3>
    <span class="grow"></span>
    <button type="button" class="icon" aria-label="Earlier" title="Earlier" onclick={() => (start = addDays(from, -7))}><Glyph name="left" /></button>
    <span class="range num">{dayMonth(dates[0])} – {dayMonth(dates[span - 1])}</span>
    <button type="button" class="icon" aria-label="Later" title="Later" onclick={() => (start = addDays(from, 7))}><Glyph name="right" /></button>
    <button type="button" class="pill" disabled={from === today} onclick={() => (start = null)}>Today</button>
  </div>

  <div class="gantt" role="table" aria-label="Two weeks of study blocks">
    <div class="line axis" role="row">
      <span class="label" role="columnheader"></span>
      {#each dates as date (date)}
        <span class="cell" class:today={date === today} class:weekend={weekend(date)} role="columnheader">
          <small>{formatDay(date, { weekday: "short" })}</small><b class="num">{Number(date.slice(8))}</b>
        </span>
      {/each}
    </div>
    {#each lanes as lane (lane.key)}
      {@const offset = lane.exam ? daysBetween(from, lane.exam.exam_date!) : -1}
      <div class="line lane" role="row" style:--tone={lane.exam ? toneOf(data, lane.exam.subject_id) : "var(--muted)"}>
        <span class="label" role="rowheader"><i class="dot"></i>{lane.title}</span>
        {#if lane.exam && offset >= 0}
          <span class="rail" style:grid-column={`2 / ${Math.min(offset, span - 1) + 3}`} aria-hidden="true"></span>
        {/if}
        {#each dates as date, index (date)}
          {@const key = `${lane.key}:${date}`}
          <!-- A drop target only: the keyboard moves blocks with Alt + ←/→. -->
          <!-- svelte-ignore a11y_interactive_supports_focus -->
          <span class="cell" class:today={date === today} class:weekend={weekend(date)} class:after={lane.exam && index > offset} class:over={over === key}
            role="cell" style:grid-column={index + 2}
            ondragover={(event) => { const moving = data.plans.find((item) => item.id === dragging); if (moving && laneOf(moving) === lane.key) { event.preventDefault(); over = key; } }}
            ondragleave={() => { if (over === key) over = null; }}
            ondrop={(event) => { event.preventDefault(); drop(lane.key, date); }}>
            {#if lane.exam && date === lane.exam.exam_date}
              <span class="pin"><Glyph name="flag" size={12} /><span>Exam</span></span>
            {/if}
            {#each lane.byDay.get(date) ?? [] as item (item.id)}
              {@const minutes = blockMinutes(item)}
              {@const on = item.id === block?.id && !guide}
              <button type="button" class="block" class:done={item.done} class:on class:dragging={dragging === item.id}
                style:--tone={toneOf(data, item.subject_id ?? lane.exam?.subject_id)} style:--w={`${Math.min(100, 60 + minutes * 0.45)}%`}
                aria-pressed={on} draggable={!actions.disabled} aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                aria-label={`${item.title}, ${formatDay(date, { weekday: "long", month: "long", day: "numeric" })} ${time(item)}, ${minutes} min${item.done ? ", done" : ""}`}
                title={`${item.title}, ${time(item)}, ${minutes} min. Alt + ←/→ moves it a day`}
                ondragstart={(event) => { dragging = item.id; event.dataTransfer?.setData("text/plain", String(item.id)); }}
                ondragend={() => { dragging = null; over = null; }}
                onkeydown={(event) => nudge(event, item)}
                onclick={() => (picked = { kind: "block", id: item.id })}>
                {#if item.done}<Glyph name="check" size={11} />{/if}<span>{blockLabel(item, lane.exam)}</span>
              </button>
            {/each}
          </span>
        {/each}
      </div>
    {/each}
    <div class="line returns" role="row">
      <span class="label" role="rowheader" title={`Returns after ${RETURN_LADDER.join(", ")} days`}><Glyph name="petal" size={12} />Spaced returns</span>
      {#each dates as date, index (date)}
        <span class="cell" class:today={date === today} class:weekend={weekend(date)} role="cell" style:grid-column={index + 2}>
          {#each returnsOn(returns, date, today) as item (item.id)}
            <button type="button" class="mark" style:--tone={toneOf(data, item.subject_id)} aria-pressed={guide?.id === item.id}
              aria-label={`Spaced return: ${returnTitle(item)}, ${item.state.next_review <= today ? "due" : shortDay(item.state.next_review)}`}
              title={returnTitle(item)} onclick={() => (picked = { kind: "return", id: item.id })}><i></i></button>
          {/each}
        </span>
      {/each}
    </div>
    <div class="line load" role="row">
      <span class="label" role="rowheader">Planned</span>
      {#each dates as date, index (date)}
        {@const minutes = dayLoad(data.plans, date)}
        {@const heavy = minutes > HEAVY_MINUTES}
        <span class="cell num" class:heavy class:today={date === today} class:weekend={weekend(date)} role="cell" style:grid-column={index + 2}
          aria-label={`${minutes} min planned${heavy ? ", heavy day" : ""}`} title={heavy ? "Heavy day" : undefined}>{minutes ? hoursMinutes(minutes) : ""}</span>
      {/each}
    </div>
  </div>

  <footer class="action" role="group" aria-label="Selection">
    {#if guide}
      <span class="petal" style:--tone={toneOf(data, guide.subject_id)}><Glyph name="petal" size={13} /></span>
      <b>{returnTitle(guide)}</b>
      <span class="muted">{dueLabel(guide)}</span>
      <span class="grow"></span>
      <button type="button" class="pill" onclick={() => actions.onopen(guide)}>Open session</button>
      {#if guide.state.next_review <= today}
        <button type="button" class="pill" disabled={actions.disabled} onclick={() => actions.ongrade(guide, "recalled")}>Recalled</button>
        <button type="button" class="pill" disabled={actions.disabled} onclick={() => actions.ongrade(guide, "shaky")}>Shaky</button>
      {/if}
    {:else if block}
      <i class="dot" style:--tone={toneOf(data, block.subject_id)}></i>
      <b>{block.title}</b>
      <span class="num muted">{shortDay(blockDay(block))}</span>
      <span class="num muted">{time(block)}</span>
      <span class="num muted">{blockMinutes(block)} min</span>
      <span class="grow"></span>
      <button type="button" class="pill" disabled={actions.disabled} onclick={() => actions.ontoggle(block)}>{block.done ? "Mark not done" : "Mark done"}</button>
      <button type="button" class="pill primary start" onclick={() => actions.onstart(block)}><Glyph name="play" size={12} />Start block</button>
      <OverflowMenu label="Block actions" items={[
        { label: "Add to calendar", disabled: actions.disabled, onselect: () => actions.onexport(block) },
        { label: "Delete block", danger: true, disabled: actions.disabled, onselect: () => { actions.ondelete(block); picked = null; } },
      ]} />
    {:else}
      <span class="muted">Select a block</span>
    {/if}
  </footer>
</section>

<style>
  .view {
    display: grid;
    min-width: 0;
    color: var(--ink);
  }
  .head,
  .group-head,
  .action {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 14px 20px;
  }
  .group-head,
  .action {
    border-top: 1px solid var(--hairline);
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
  .empty {
    padding: 0 20px 18px;
  }
  .icon {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--control-h);
    height: var(--control-h);
    padding: 0;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
    background: transparent;
    color: var(--muted);
  }
  .icon:hover {
    color: var(--ink);
  }
  .range {
    min-width: 116px;
    font-size: var(--fs-control);
    text-align: center;
    white-space: nowrap;
  }
  .gantt {
    display: grid;
    padding: 0 20px 14px;
  }
  .line {
    display: grid;
    grid-template-columns: clamp(84px, 14%, 150px) repeat(var(--span), minmax(0, 1fr));
    align-items: stretch;
  }
  .label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding-right: 10px;
    overflow: hidden;
    font-size: var(--fs-control);
    font-weight: 500;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .cell {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
    min-width: 0;
    padding: 6px 2px;
    border-left: 1px solid var(--hairline);
  }
  .cell.weekend {
    background: color-mix(in srgb, var(--ink) 3%, transparent);
  }
  .cell.today {
    background: color-mix(in srgb, var(--accent) 9%, transparent);
  }
  .cell.over {
    background: color-mix(in srgb, var(--tone) 18%, transparent);
  }
  .axis .cell {
    align-items: center;
    gap: 0;
    padding: 4px 0 8px;
  }
  .axis small {
    color: var(--muted);
    font-size: var(--fs-chrome);
  }
  .axis b {
    font-size: 14px;
    font-weight: 600;
  }
  .axis .today b {
    color: var(--accent);
  }
  .lane {
    min-height: 50px;
    border-top: 1px solid var(--hairline);
  }
  .rail {
    grid-row: 1;
    align-self: center;
    height: 2px;
    background: color-mix(in srgb, var(--tone) 35%, transparent);
    pointer-events: none;
  }
  .lane .cell {
    grid-row: 1;
  }
  .lane .cell.after > * {
    opacity: 0.4;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: var(--r-control);
    background: var(--tone);
  }
  .pin {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: 0 2px;
    height: 26px;
    overflow: hidden;
    border: 1px solid var(--tone);
    border-radius: var(--r-item);
    background: color-mix(in srgb, var(--tone) 22%, var(--surface));
    font-size: var(--fs-chrome);
    font-weight: 600;
  }
  .pin span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .block {
    display: flex;
    align-items: center;
    gap: 3px;
    width: var(--w);
    min-width: 24px;
    height: 26px;
    padding: 0 4px;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--tone) 70%, transparent);
    border-radius: var(--r-item);
    background: color-mix(in srgb, var(--tone) 14%, var(--surface));
    color: var(--ink);
    font-size: 11px;
    text-align: left;
    cursor: grab;
    transition: transform var(--motion-ms) var(--motion-ease), opacity var(--motion-ms) var(--motion-ease);
  }
  .block span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .block:hover {
    transform: translateY(-1px);
  }
  .block.done {
    border-color: transparent;
    background: color-mix(in srgb, var(--tone) 34%, var(--surface));
  }
  .block.on {
    box-shadow: 0 0 0 2px var(--tone);
  }
  .block.dragging {
    opacity: 0.4;
  }
  .returns,
  .load {
    border-top: 1px solid var(--hairline);
  }
  .returns .label,
  .load .label {
    color: var(--muted);
  }
  .returns .cell {
    flex-direction: row;
    align-items: center;
    justify-content: center;
    min-height: 34px;
  }
  .mark {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--r-control);
    background: transparent;
  }
  .mark i {
    width: 9px;
    height: 9px;
    border: 2px solid var(--tone);
    border-radius: var(--r-control) 0;
    transform: rotate(45deg);
  }
  .mark[aria-pressed="true"] {
    box-shadow: 0 0 0 2px var(--tone);
  }
  .load .label {
    font-weight: 400;
  }
  .load .cell {
    align-items: center;
    min-height: 30px;
    color: var(--muted);
    font-size: var(--fs-chrome);
  }
  .load .cell.heavy {
    color: var(--warning);
    font-weight: 600;
  }
  .action {
    flex-wrap: wrap;
    min-height: 60px;
    box-sizing: border-box;
    font-size: var(--fs-control);
  }
  .action b {
    min-width: 0;
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .petal {
    color: var(--tone);
  }
  .start {
    height: var(--control-h-lg);
  }
  @container (max-width: 720px) {
    .head,
    .group-head,
    .action,
    .gantt {
      padding-inline: 12px;
    }
    .head,
    .group-head {
      flex-wrap: wrap;
      row-gap: 10px;
    }
    .head h3,
    .group-head h3 {
      flex-basis: 100%;
    }
    .range {
      min-width: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .block {
      transition: none;
    }
    .block:hover {
      transform: none;
    }
  }
  :global(:root[data-motion="reduced"]) .block {
    transition: none;
  }
  :global(:root[data-motion="reduced"]) .block:hover {
    transform: none;
  }
</style>
