<script module lang="ts">
  import type { CalendarTask } from "./types";

  /**
   * `style` sets `--block`, the event's colour (subject, palette slot or calendar), which tints it.
   * `key` names the event to the calendar's Delete key; `ondelete` is absent for a read-only calendar's event.
   */
  export type PlanEvent = { key: string; title: string; start: number; end: number; column: number; columns: number; style: string;
    picked: boolean; open: (click: MouseEvent) => void; ondelete?: () => void };
  /** `at` is its planned start minute, `key` its name to the Delete key, `color` its study subject's; unlinked tasks stay neutral. */
  export type PlanTask = { task: CalendarTask; at: number | null; key: string; color?: string; picked: boolean;
    open: (click: MouseEvent) => void; ontoggle: () => void; ondelete: () => void };
</script>

<script lang="ts">
  import { PLAN_END, PLAN_LENGTH, PLAN_START } from "./plan";
  import { clock12 as clock } from "./dates";
  import EventDelete from "./EventDelete.svelte";
  import TaskCheck from "./TaskCheck.svelte";

  /** One day's hours beside its tasks; Plan drops a task into the next free gap. */
  let { now = null, events, tasks, busy = false, onplan, onunplan }: {
    /** Current minute when the day is today. */
    now?: number | null;
    events: PlanEvent[];
    tasks: PlanTask[];
    busy?: boolean;
    onplan: (id: string) => void;
    onunplan: (id: string) => void;
  } = $props();
  /** An hour's height in px, the week grid's. */
  const HOUR = 72;
  const hours = Array.from({ length: (PLAN_END - PLAN_START) / 60 }, (_, i) => PLAN_START / 60 + i);
  const top = (m: number) => ((Math.max(PLAN_START, Math.min(PLAN_END, m)) - PLAN_START) / 60) * HOUR;
  const live = $derived(now !== null && now >= PLAN_START && now <= PLAN_END ? now : null);
</script>

<section class="plan" aria-label="Day plan">
  <div class="hours">
    <div class="timeline" style:height={`${hours.length * HOUR}px`}>
      {#each hours as hr (hr)}
        <span class="hr" class:hidden={live !== null && Math.abs(hr * 60 - live) < 20} style:top={`${top(hr * 60)}px`}>{clock(hr * 60)}</span>
      {/each}
      {#each events as e (e.key)}
        {#if e.end > PLAN_START && e.start < PLAN_END}
          <div class="blk event" class:picked={e.picked} data-event={e.key} style={e.style}
            style:top={`${top(e.start) + 1}px`} style:height={`${Math.max(26, top(e.end) - top(e.start) - 2)}px`}
            style:left={`calc(${(e.column / e.columns) * 100}% + 2px)`} style:width={`calc(${100 / e.columns}% - 6px)`}>
            <button class="open" aria-current={e.picked ? "true" : undefined} onclick={e.open}><strong>{e.title}</strong><span>{clock(e.start)}</span></button>
            {#if e.ondelete}<EventDelete title={e.title} ondelete={e.ondelete} />{/if}
          </div>
        {/if}
      {/each}
      {#each tasks.filter((t) => t.at !== null) as t (t.key)}
        <div class="blk task" class:done={t.task.status === "done"} class:picked={t.picked} data-event={t.key}
          style:top={`${top(t.at ?? 0) + 1}px`} style:height={`${(PLAN_LENGTH / 60) * HOUR - 2}px`}>
          <TaskCheck task={t.task} color={t.color} ontoggle={t.ontoggle} />
          <button class="open" aria-current={t.picked ? "true" : undefined} onclick={t.open}><strong>{t.task.title}</strong></button>
          <EventDelete title={t.task.title} ondelete={t.ondelete} />
        </div>
      {/each}
      {#if live !== null}<div class="now" style:top={`${top(live)}px`} aria-hidden="true"><span>{clock(live)}</span></div>{/if}
    </div>
  </div>
  <div class="tasks">
    <h3>Tasks</h3>
    <ul class="row-list">
      {#each tasks as t (t.key)}
        <li class:done={t.task.status === "done"} class:picked={t.picked} data-event={t.key}>
          <TaskCheck task={t.task} color={t.color} ontoggle={t.ontoggle} />
          <button class="title" aria-current={t.picked ? "true" : undefined} onclick={t.open}>{t.task.title}</button>
          {#if t.task.status !== "done"}
            <button class="button" disabled={busy}
              aria-label={t.at !== null ? `Unplan ${t.task.title} (${clock(t.at)})` : `Plan ${t.task.title}`}
              title={t.at !== null ? "Take it off the day" : "Put it in the next free half hour"}
              onclick={() => (t.at !== null ? onunplan(t.task.id!) : onplan(t.task.id!))}>{t.at !== null ? clock(t.at) : "Plan"}</button>
          {/if}
          <EventDelete title={t.task.title} ondelete={t.ondelete} />
        </li>
      {:else}
        <li class="none">No open tasks</li>
      {/each}
    </ul>
  </div>
</section>

<style>
  /* The grid's hours, blocks and now line on the left; the tasks to place on the right, a hairline apart. */
  .plan {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1.4fr) minmax(300px, 1fr);
    min-height: 0;
  }
  .hours,
  .tasks {
    min-width: 0;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }
  /* No scrollbar, as in the week's hours: it would lie over the blocks' x. */
  .hours {
    padding: 12px 0;
    scrollbar-width: none;
  }
  .tasks {
    border-left: 1px solid var(--hairline);
  }
  .timeline {
    position: relative;
    margin-left: var(--gutter);
    border-left: 1px solid var(--grid-line);
    background-image: linear-gradient(to bottom, var(--hairline) 1px, transparent 1px);
    background-size: 100% 72px;
  }
  .hr,
  .now span {
    position: absolute;
    right: calc(100% + 10px);
    font-size: var(--fs-label);
    line-height: 1;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    transform: translateY(-50%);
  }
  .hr {
    color: var(--muted);
  }
  .hr.hidden {
    visibility: hidden;
  }
  .blk {
    position: absolute;
    display: flex;
    overflow: hidden;
    border-radius: var(--r-event);
    color: var(--ink);
    font-size: var(--fs-control);
    line-height: 1.3;
    text-align: left;
    white-space: nowrap;
  }
  .blk strong {
    min-width: 0;
    overflow: hidden;
    font-weight: 500;
    text-overflow: ellipsis;
  }
  .blk.event {
    background: color-mix(in srgb, var(--block) var(--tint), var(--solid-panel));
  }
  .blk.event:hover {
    background: color-mix(in srgb, var(--block) var(--tint-hot), var(--solid-panel));
  }
  .open {
    display: flex;
    flex: 1;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    padding: 5px 8px;
    overflow: hidden;
    background: none;
    text-align: left;
  }
  .open span {
    color: color-mix(in srgb, var(--ink) 70%, var(--block));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  /* The block clips what lies outside it: the focus ring is drawn inside. */
  .open:focus-visible {
    outline-offset: -2px;
  }
  .picked {
    outline: 2px solid var(--ink);
    outline-offset: -2px;
  }
  .blk.task {
    left: 2px;
    width: calc(100% - 6px);
    --task-box: 13px;
    padding-left: 8px;
    border: 1px solid var(--hairline);
    background: var(--solid-panel);
  }
  .task > .open {
    align-items: center;
  }
  .now {
    position: absolute;
    left: 0;
    right: 0;
    z-index: 2;
    height: 1px;
    background: var(--accent);
    pointer-events: none;
  }
  .now span {
    color: var(--today-ink);
    font-weight: 600;
  }
  h3 {
    margin: 0;
    padding: 14px var(--page-x) 8px;
  }
  .row-list > :first-child {
    border-top: 1px solid var(--hairline);
  }
  /* The x stands between Plan and the scrollbar, which the window draws over the right edge. */
  li {
    padding-right: 38px;
  }
  li > :global(.event-x) {
    right: 14px;
  }
  .title {
    flex: 1;
    min-width: 0;
    min-height: var(--control-h);
    padding: 0;
    overflow: hidden;
    background: none;
    font-weight: 500;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .button {
    font-variant-numeric: tabular-nums;
  }
  .done :is(.title, strong) {
    color: var(--muted);
    text-decoration: line-through;
  }
  .none {
    color: var(--muted);
  }
  @container calendar (max-width: 560px) {
    .plan {
      display: flex;
      flex-direction: column;
      overflow: auto;
    }
    .hours,
    .tasks {
      flex: none;
      overflow: visible;
    }
    .hours {
      padding-block: 22px;
    }
    h3 {
      padding-inline: 14px;
    }
    .tasks {
      order: -1;
      border-left: 0;
    }
  }
</style>
