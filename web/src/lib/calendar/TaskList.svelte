<script lang="ts">
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import { tickBox } from "../ui/tickBox";
  import { subjectOf, type Subject } from "./palette";
  import type { CalendarTask } from "./types";

  /** Every task, whenever it is due: the open ones by date, then what is finished. */
  let { tasks, subjects, today, when, busy, onopen, ontoggle }: {
    tasks: CalendarTask[];
    subjects: Subject[];
    today: string;
    /** A task's due date as words. */
    when: (due: string) => string;
    busy: boolean;
    onopen: (task: CalendarTask) => void;
    /** Resolves to whether it was saved. */
    ontoggle: (task: CalendarTask) => Promise<boolean>;
  } = $props();
  const closed = (task: CalendarTask) => task.status === "done" || task.status === "cancelled";
  const late = ({ due, status }: CalendarTask) => !!due && status !== "done" && status !== "cancelled" && (due.length === 10 ? due < today : Date.parse(due) < Date.now());
  const open = $derived(tasks.filter((task) => !closed(task)).sort((a, b) => (a.due || "9").localeCompare(b.due || "9")));
  const finished = $derived(tasks.filter(closed));
</script>

{#snippet row(task: CalendarTask)}
  <li class:done={closed(task)}>
    <input type="checkbox" checked={task.status === "done"} disabled={busy} style:border-color={subjectOf(task, subjects)?.color}
      aria-label={`${task.status === "done" ? "Reopen" : "Complete"} ${task.title}`} onchange={(event) => tickBox(event, ontoggle(task), () => task.status === "done")} />
    <button type="button" class="open" onclick={() => onopen(task)}>{task.title}</button>
    {#if task.repeat_frequency}<span class="mark" role="img" aria-label="Repeats"><Icon name="refresh" size={13} /></span>{/if}
    {#if !closed(task) && ["high", "urgent"].includes(task.priority)}<span class="badge">{task.priority === "high" ? "High" : "Urgent"}</span>{/if}
    <span class="due" class:late={late(task)}>{task.status === "cancelled" ? "Cancelled" : task.due ? when(task.due) : ""}</span>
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
  input {
    z-index: 1;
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
