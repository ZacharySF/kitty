<script lang="ts">
  import Icon from "../Icon.svelte";
  import QuickAdd from "../ui/QuickAdd.svelte";
  import { formatDay, hoursMinutes } from "./planning";
  import TaskList from "./TaskList.svelte";
  import type { Collection, Item, Workspace } from "./types";

  /**
   * Study's persistent class list: each class with this week's time and its next exam.
   * Choosing one opens its tasks and concepts under it and gives the pane beside to it.
   * "Open study" holds the tasks without a class. ✎ opens the full editor.
   */
  let { data, subjectId = $bindable(), projectId = $bindable(), locked, disabled, onedit, oncreate, ontoggle }: {
    data: Workspace;
    subjectId: string;
    projectId: string;
    /** A session is running or paused, so its class cannot change. */
    locked: boolean;
    disabled: boolean;
    onedit: (kind: Collection, item?: Item, defaults?: Partial<Item>) => void;
    oncreate: (kind: Collection, fields: Record<string, unknown>) => Promise<boolean>;
    ontoggle: (task: Item) => void;
  } = $props();

  const PALETTE = ["#7c6fdb", "#d05080", "#3a9ad9", "#40a080", "#e0a040", "#c06cd0"];
  /** Seconds per subject since Monday, from the per-day subject split. */
  const week = $derived.by(() => {
    const totals = new Map<number | null, number>();
    for (const day of data.stats.days)
      if (day.date >= data.stats.week_start)
        for (const part of day.subjects) totals.set(part.id, (totals.get(part.id) || 0) + part.seconds);
    return totals;
  });
  /** Each class's nearest exam from today on. */
  const exams = $derived.by(() => {
    const next = new Map<number, Item>();
    for (const exam of data.exams) {
      if (exam.subject_id == null || !exam.exam_date || exam.exam_date < data.stats.today) continue;
      const seen = next.get(exam.subject_id);
      if (!seen || exam.exam_date < (seen.exam_date ?? "")) next.set(exam.subject_id, exam);
    }
    return next;
  });
  const rows = $derived([
    ...data.subjects.map((item) => ({ key: String(item.id), id: item.id as number | null, name: item.name || "Class", color: item.color || "var(--subtle)", item })),
    { key: "", id: null, name: "Open study", color: "var(--subtle)", item: undefined },
  ]);
  const concepts = $derived(data.projects.filter((item) => subjectId && item.subject_id === Number(subjectId)));
  const clock = (seconds: number) => hoursMinutes(Math.round(seconds / 60));

  function pick(key: string) {
    if (subjectId === key) return;
    subjectId = key;
    projectId = "";
  }
</script>

{#snippet plus(label: string, props: Record<string | symbol, unknown>)}
  <button type="button" class="icon" aria-label={label} title={label} {disabled} {...props}><Icon name="plus" size={15} /></button>
{/snippet}

<aside class="classes" aria-label="Classes">
  <div class="title">
    <h1>Study</h1>
    <QuickAdd label="Add class" placeholder="CHEM 117" placement="bottom-start"
      onsave={(name) => oncreate("subjects", { name, color: PALETTE[data.subjects.length % PALETTE.length] })}
      onmore={(name) => onedit("subjects", undefined, { name })}>
      {#snippet trigger(props)}{@render plus("Add class", props)}{/snippet}
    </QuickAdd>
  </div>
  {#if !data.subjects.length}<p class="empty">Add a class to colour your sessions.</p>{/if}
  <ul class="list">
    {#each rows as row (row.key)}
      {@const on = subjectId === row.key}
      {@const exam = row.id == null ? undefined : exams.get(row.id)}
      {@const tasks = data.tasks.filter((task) => (task.subject_id ?? null) === row.id)}
      <li class:on>
        <div class="head">
          <button type="button" class="class-row" aria-expanded={on} disabled={locked && !on}
            title={locked && !on ? "Stop the session to switch class" : undefined} onclick={() => pick(row.key)}>
            <span class="bar" style:background={row.color} aria-hidden="true"></span>
            <span class="name">{row.name}</span>
            <span class="num">{clock(week.get(row.id) || 0)}</span>
            <span class="sub">{#if exam}{exam.title} <span class="num">{formatDay(exam.exam_date ?? "", { month: "short", day: "numeric" })}</span>{:else if row.item}No exam set{:else}No class{/if}</span>
          </button>
          {#if row.item}{@const item = row.item}<button type="button" class="mini" aria-label={`Edit class ${row.name}`} onclick={() => onedit("subjects", item)}>✎</button>{/if}
        </div>
        {#if on}
          <div class="open">
            {#if tasks.length}
              <TaskList {tasks} subjects={data.subjects} {disabled} {ontoggle} onedit={(task) => onedit("tasks", task)} />
            {:else}
              <p class="empty">Nothing due for this class</p>
            {/if}
            {#if row.item}
              <div class="concepts" role="group" aria-label="Concepts">
                {#each concepts as concept (concept.id)}
                  <span class="concept">
                    <button type="button" class="chip" aria-pressed={projectId === String(concept.id)} disabled={locked}
                      onclick={() => (projectId = projectId === String(concept.id) ? "" : String(concept.id))}>{concept.name}</button>
                    <button type="button" class="mini" aria-label={`Edit concept ${concept.name}`} onclick={() => onedit("projects", concept)}>✎</button>
                  </span>
                {/each}
                <QuickAdd label="Add concept" placeholder="Stereochemistry" placement="bottom-start"
                  onsave={(name) => oncreate("projects", { name, subject_id: Number(subjectId) })}
                  onmore={(name) => onedit("projects", undefined, { name, subject_id: Number(subjectId) })}>
                  {#snippet trigger(props)}
                    <button type="button" class="chip add" title="Add concept" {disabled} {...props}><Icon name="plus" size={12} />Concept</button>
                  {/snippet}
                </QuickAdd>
              </div>
            {/if}
          </div>
        {/if}
      </li>
    {/each}
  </ul>
</aside>

<style>
  .classes {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
    padding-top: 8px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 6px 4px 10px;
  }
  h1 {
    margin: 0;
  }
  .icon {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: var(--control-h);
    height: var(--control-h);
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--r-control);
    background: transparent;
    color: var(--muted);
  }
  .icon:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }
  .list {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .head {
    position: relative;
  }
  .class-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 2px 10px;
    width: 100%;
    padding: 9px 10px;
    border: 0;
    border-radius: var(--r-item);
    background: transparent;
    color: var(--ink);
    text-align: left;
    cursor: pointer;
  }
  .class-row:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .on .class-row {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }
  .class-row:disabled {
    cursor: default;
    opacity: 0.7;
  }
  .bar {
    grid-row: span 2;
    align-self: stretch;
    width: 3px;
    border-radius: 2px;
  }
  .name {
    overflow: hidden;
    font: 600 14px/1.25 var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .num {
    color: var(--muted);
    font: 500 11px/1 var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  .sub {
    grid-column: 2 / 4;
    overflow: hidden;
    color: var(--muted);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sub .num {
    font-size: 11px;
  }
  /* ✎ sits over the row's time, shown on hover or focus. */
  .head > .mini {
    position: absolute;
    top: 50%;
    right: 6px;
    transform: translateY(-50%);
  }
  .mini {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 999px;
    background: var(--surface-raised);
    color: var(--muted);
    font-size: 12px;
    opacity: 0;
  }
  .head:hover > .mini,
  .concept:hover > .mini,
  .mini:focus-visible {
    opacity: 1;
  }
  .mini:hover {
    border-color: var(--hairline);
    color: var(--ink);
  }
  @media (hover: none) {
    .mini {
      opacity: 1;
    }
  }
  .open {
    display: grid;
    gap: 6px;
    padding: 4px 0 6px 13px;
  }
  .empty {
    margin: 0;
    padding: 4px 8px;
    color: var(--muted);
    font-size: 12.5px;
  }
  .concepts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    padding: 0 8px;
  }
  .concept {
    display: inline-flex;
    align-items: center;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    height: 24px;
    padding: 0 10px;
    overflow: hidden;
    border: 1px solid var(--hairline);
    border-radius: 999px;
    background: transparent;
    color: var(--ink);
    font: 500 12px/1 var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chip[aria-pressed="true"] {
    border-color: color-mix(in srgb, var(--ink) 30%, var(--hairline));
    background: color-mix(in srgb, var(--ink) 9%, transparent);
  }
  .chip.add {
    border-style: dashed;
    color: var(--muted);
  }
  .chip:hover:not(:disabled) {
    color: var(--ink);
  }
  .concept > .mini {
    width: 24px;
  }
</style>
