<script lang="ts">
  import QuickAdd from "../ui/QuickAdd.svelte";
  import Select from "../ui/Select.svelte";
  import { daysBetween } from "./planning";
  import { ranked } from "./TaskList.svelte";
  import TimerPanel from "./TimerPanel.svelte";
  import type { Collection, Item, Settings, Workspace } from "./types";

  /**
   * Session, one column: the class's current task is the headline with its checklist, Up next
   * lists what follows with the breaks between, and the timer is the band at the foot. The
   * pane's header already names the class, so the column does not. Picking a queued task makes
   * it the headline.
   */
  let { data, subjectId, projectId, targetId = $bindable(), taskId, remaining, clockLabel, phaseTotal, now, disabled, locked, ontimer, onsettings, onchecklist, oncreate, onpick }: {
    data: Workspace;
    subjectId: string;
    projectId: string;
    targetId: string;
    /** The task picked as current; the class's first open task when unset or done. */
    taskId: number | null;
    remaining: number;
    clockLabel: string;
    phaseTotal: number;
    /** The server-adjusted wall clock, in milliseconds. */
    now: number;
    disabled: boolean;
    /** A session is running or paused, so its class cannot change. */
    locked: boolean;
    ontimer: (action: string) => void;
    onsettings: (next: Settings) => Promise<boolean>;
    onchecklist: (task: Item, checklistId: string) => void;
    oncreate: (kind: Collection, fields: Record<string, unknown>) => Promise<boolean>;
    onpick: (task: Item) => void;
  } = $props();

  const QUEUED = 3;
  const selected = $derived(subjectId ? Number(subjectId) : null);
  const concept = $derived(data.projects.find((item) => String(item.id) === projectId));
  const open = $derived(ranked(data.tasks.filter((item) => !item.done)));
  const mine = $derived(open.filter((item) => (item.subject_id ?? null) === selected));
  const current = $derived(mine.find((item) => item.id === taskId) ?? mine[0]);
  const exam = $derived(selected == null ? undefined : data.exams
    .filter((item) => item.subject_id === selected && item.exam_date && item.exam_date >= data.stats.today)
    .sort((a, b) => (a.exam_date ?? "").localeCompare(b.exam_date ?? ""))[0]);
  const examDays = $derived(exam ? daysBetween(data.stats.today, exam.exam_date ?? data.stats.today) : 0);
  const focusMinutes = $derived(Math.round(data.settings.focus_seconds / 60));
  const breakMinutes = $derived(Math.round(data.settings.short_break_seconds / 60));
  /** What follows the current task: a break before each queued task (none first while on a break). */
  const queue = $derived.by(() => {
    const onBreak = data.timer.status !== "idle" && data.timer.phase === "short_break";
    const items: ({ kind: "break"; key: string } | { kind: "task"; key: string; task: Item })[] = [];
    open.filter((item) => item.id !== current?.id).slice(0, QUEUED).forEach((task, index) => {
      if (index > 0 || !onBreak) items.push({ kind: "break", key: `break-${index}` });
      items.push({ kind: "task", key: `task-${task.id}`, task });
    });
    return items;
  });
  /** When the queue would end if the session ran on from now. */
  const ends = $derived.by(() => {
    const timer = data.timer;
    const lead = timer.status === "idle" ? 300 + data.settings.focus_seconds
      : remaining + (timer.phase === "priming" ? data.settings.focus_seconds : 0);
    const queued = queue.reduce((sum, item) => sum + (item.kind === "break" ? data.settings.short_break_seconds : data.settings.focus_seconds), 0);
    return new Date(now + (lead + queued) * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  });
  const color = (id: number | null | undefined) => data.subjects.find((item) => item.id === id)?.color || "var(--subtle)";
  const subjectOptions = $derived([{ value: "", label: "No class" }, ...data.subjects.map((item) => ({ value: String(item.id), label: item.name ?? "", color: item.color }))]);
  let adding = $state(false);
  /** The new task's class: the chosen class until picked otherwise. */
  let taskSubject = $derived(subjectId);

  /** T: opens Add to queue. */
  export function addToQueue() {
    adding = true;
  }
</script>

<section class="session" aria-label="Current task">
  {#if concept || exam}
    <p class="top">
      {#if concept}<span class="concept">{concept.name}</span>{/if}
      {#if exam}<span class="exam">{exam.title} <span class="num">{examDays === 0 ? "Today" : examDays === 1 ? "1 day" : `${examDays} days`}</span></span>{/if}
    </p>
  {/if}
  <h3 class:none={!current}>{current?.title || "Nothing due for this class"}</h3>
  {#if current?.checklist?.length}
    <div class="checks">
      {#each current.checklist as entry (entry.id)}
        <button type="button" class="check" role="checkbox" aria-checked={entry.done} {disabled} onclick={() => onchecklist(current, entry.id)}>
          <span class="box" aria-hidden="true"></span><span class="t">{entry.text}</span>
        </button>
      {/each}
    </div>
  {/if}

  <section class="queue" aria-label="Up next">
    <div class="lbl">
      <span>Up next</span>
      {#if queue.length}<span class="n">ends {ends}</span>{/if}
      <QuickAdd label="Add to queue" placeholder="Redo problem set 4" placement="bottom-end" bind:open={adding}
        onsave={(title) => oncreate("tasks", { title, subject_id: taskSubject ? Number(taskSubject) : null, project_id: null, priority: "normal", due_date: null, done: false, checklist: [] })}>
        {#snippet trigger(props)}
          <button type="button" class="add" title="Add to queue (T)" {disabled} {...props}>+ Add <kbd>T</kbd></button>
        {/snippet}
        {#snippet chips()}{#if data.subjects.length}<Select kind="list" label="Task class" options={subjectOptions} bind:value={taskSubject} />{/if}{/snippet}
      </QuickAdd>
    </div>
    {#if queue.length}
      <ol>
        {#each queue as item (item.key)}
          {#if item.kind === "break"}
            <li class="brk"><span class="dash" aria-hidden="true"></span><span class="t">Break</span><span class="min">{breakMinutes} min</span></li>
          {:else}
            {@const other = locked && (item.task.subject_id ?? null) !== selected}
            <li>
              <button type="button" class="row-btn" title={other ? "Stop the session to switch class" : "Study this now"} disabled={other}
                onclick={() => onpick(item.task)}><span class="dot" style:background={color(item.task.subject_id)} aria-hidden="true"></span><span class="t">{item.task.title}</span></button>
              <span class="min">{focusMinutes} min</span>
            </li>
          {/if}
        {/each}
      </ol>
    {/if}
  </section>

  <TimerPanel {data} bind:targetId {remaining} {clockLabel} {phaseTotal} {disabled} {ontimer} {onsettings} />
</section>

<style>
  /* One column on the pane's surface: the task, Up next, then the timer at the foot. */
  .session {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-width: 0;
    min-height: 100%;
    padding: 28px 32px 24px;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 16px;
    margin: 0 0 -10px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 999px;
  }
  .exam {
    display: inline-flex;
    gap: 8px;
  }
  .exam .num {
    color: var(--warning);
  }
  .num,
  .n,
  .min {
    font-family: var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  h3 {
    margin: 0;
    color: var(--ink);
    font: 600 34px / 1.15 var(--font-ui);
    letter-spacing: -0.015em;
    overflow-wrap: anywhere;
  }
  h3.none {
    color: var(--muted);
    font-size: 24px;
    font-weight: 500;
  }
  .checks {
    display: grid;
    gap: 2px;
    margin: -6px -8px 0;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 40px;
    padding: 4px 8px;
    border: 0;
    border-radius: var(--r-item);
    background: transparent;
    color: var(--ink);
    font: 500 calc(var(--fs-control) + 1.5px) / 1.3 var(--font-ui);
    text-align: left;
    cursor: pointer;
  }
  .check:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .box {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 16px;
    height: 16px;
    border: 1.5px solid color-mix(in srgb, var(--muted) 70%, transparent);
    border-radius: 5px;
  }
  .check[aria-checked="true"] .box {
    border-color: var(--accent);
    background: var(--accent);
  }
  .check[aria-checked="true"] .box::after {
    content: "";
    width: 7px;
    height: 4px;
    margin-top: -2px;
    border: solid var(--solid-void, var(--canvas));
    border-width: 0 0 2px 2px;
    transform: rotate(-45deg);
  }
  .check[aria-checked="true"] .t {
    color: var(--subtle);
    text-decoration: line-through;
  }
  .t {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .queue {
    display: grid;
    gap: 4px;
    min-width: 0;
    margin-top: 6px;
  }
  .lbl {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: var(--control-h);
    color: var(--muted);
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  .n {
    color: var(--subtle);
    font-size: var(--fs-chrome);
    font-weight: 500;
  }
  .lbl > :global(:last-child) {
    margin-left: auto;
  }
  ol {
    display: grid;
    gap: 2px;
    margin: 0 -8px;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 38px;
    padding: 0 8px;
    border-radius: var(--r-item);
  }
  li:hover:not(.brk) {
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .row-btn {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 38px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ink);
    font: 500 var(--fs-control) var(--font-ui);
    text-align: left;
    cursor: pointer;
  }
  .row-btn:disabled {
    cursor: default;
    color: var(--muted);
  }
  .brk {
    min-height: 28px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .dash {
    flex: none;
    width: 8px;
    height: 2px;
    border-radius: 2px;
    background: var(--success);
  }
  .min {
    flex: none;
    color: var(--muted);
    font-size: var(--fs-chrome);
  }
  .add {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: var(--control-h);
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-control);
    background: transparent;
    color: var(--muted);
    font: 600 var(--fs-label) / 1 var(--font-ui);
    cursor: pointer;
  }
  .add:hover:not(:disabled) {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }
  .add kbd {
    font-size: var(--fs-chrome);
  }
  @container study (max-width: 760px) {
    .session {
      padding: 20px 16px;
    }
    h3 {
      font-size: 26px;
    }
    h3.none {
      font-size: 20px;
    }
  }
</style>
