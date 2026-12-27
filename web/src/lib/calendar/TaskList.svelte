<script lang="ts">
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import EventDelete from "./EventDelete.svelte";
  import TaskCheck from "./TaskCheck.svelte";
  import { taskKey } from "./eventDelete";
  import { subjectOf, type Subject } from "./palette";
  import type { CalendarTask } from "./types";

  /** Every task, whenever it is due: the open ones by date, then what is finished. */
  let { tasks, subjects, today, picked, when, onopen, ontoggle, ondelete }: {
    tasks: CalendarTask[];
    subjects: Subject[];
    today: string;
    /** The selected task's key. */
    picked: string | null;
    /** A task's due date as words. */
    when: (due: string) => string;
    onopen: (task: CalendarTask, click: MouseEvent) => void;
    ontoggle: (task: CalendarTask) => void;
    ondelete: (task: CalendarTask) => void;
  } = $props();
  const closed = (task: CalendarTask) => task.status === "done" || task.status === "cancelled";
  const late = ({ due, status }: CalendarTask) => !!due && status !== "done" && status !== "cancelled" && (due.length === 10 ? due < today : Date.parse(due) < Date.now());
  const open = $derived(tasks.filter((task) => !closed(task)).sort((a, b) => (a.due || "9").localeCompare(b.due || "9")));
  const finished = $derived(tasks.filter(closed));
</script>

{#snippet row(task: CalendarTask)}
  <li class:done={closed(task)} class:picked={picked === taskKey(task)} data-event={taskKey(task)}>
    <TaskCheck {task} color={subjectOf(task, subjects)?.color} ontoggle={() => ontoggle(task)} />
    <button type="button" class="open" aria-current={picked === taskKey(task) ? "true" : undefined} onclick={(click) => onopen(task, click)}>{task.title}</button>
    {#if task.repeat_frequency}<span class="mark" role="img" aria-label="Repeats"><Icon name="refresh" size={13} /></span>{/if}
    {#if !closed(task) && ["high", "urgent"].includes(task.priority)}<span class="badge">{task.priority === "high" ? "High" : "Urgent"}</span>{/if}
    <span class="due" class:late={late(task)}>{task.status === "cancelled" ? "Cancelled" : task.due ? when(task.due) : ""}</span>
    <EventDelete title={task.title} ondelete={() => ondelete(task)} />
  </li>
{/snippet}

<section class="tasks" aria-label="All tasks">
  {#if open.length}<ul class="row-list">{#each open as task (task.id)}{@render row(task)}{/each}</ul>
  {:else}<EmptyState title={finished.length ? "All done" : "No tasks yet"} />{/if}
  {#if finished.length}
    <details>
      <summary>Finished</summary>
      <ul class="row-list">{#each finished as task (task.id)}{@render row(task)}{/each}</ul>
    </details>
  {/if}
</section>

<style>
  .open {
    flex: 1;
    min-width: 0;
    padding: 0;
    overflow: hidden;
    background: none;
    color: var(--ink);
    font-weight: 500;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The whole row opens the task; its checkbox stands above that. */
  .open::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  /* The x stands beside the date, clear of the scrollbar, which the window draws over the right edge. */
  li {
    padding-right: 38px;
  }
  li > :global(.event-x) {
    right: 14px;
  }
  .picked {
    outline: 2px solid var(--ink);
    outline-offset: -2px;
  }
  .due,
  .mark {
    flex: none;
    display: grid;
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .late {
    color: var(--warning);
  }
  .badge {
    --tone: var(--warning);
  }
  .done .open {
    color: var(--muted);
    text-decoration: line-through;
  }
  summary {
    padding: 14px var(--page-x) 10px;
  }
  @media (max-width: 760px) {
    summary {
      padding-inline: 14px;
    }
  }
</style>
