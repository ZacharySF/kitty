<script lang="ts" module>
  import type { Item } from "./types";

  const RANK: Record<string, number> = { high: 0, normal: 1, low: 2 };
  /** Open first, then by priority, then by due date (undated last). */
  export function ranked(tasks: Item[]) {
    return [...tasks].sort((a, b) => Number(a.done) - Number(b.done)
      || (RANK[a.priority || "normal"] ?? 1) - (RANK[b.priority || "normal"] ?? 1)
      || (a.due_date || "9999").localeCompare(b.due_date || "9999"));
  }
</script>

<script lang="ts">
  import { formatDay } from "./planning";
  /** A class's tasks under its row: check, subject dot, title, due date; ✎ opens the editor. */
  let { tasks, subjects, disabled = false, ontoggle, onedit }: {
    tasks: Item[];
    subjects: Item[];
    disabled?: boolean;
    ontoggle: (task: Item) => void;
    onedit?: (task: Item) => void;
  } = $props();

  const sorted = $derived(ranked(tasks));
  const color = (id: number | null | undefined) => subjects.find((item) => item.id === id)?.color || "var(--subtle)";
</script>

<ul class="task-list">
  {#each sorted as task (task.id)}
    <li class:done={task.done}>
      <label class="task">
        <input type="checkbox" checked={task.done} {disabled} onchange={() => ontoggle(task)} />
        <span class="dot" style:background={color(task.subject_id)} aria-hidden="true"></span>
        <span class="title">{task.title}</span>
        {#if task.priority === "high" && !task.done}<span class="flag">High</span>{/if}
        {#if task.due_date && !task.done}<span class="due">{formatDay(task.due_date, { month: "short", day: "numeric" })}</span>{/if}
      </label>
      {#if onedit}<button type="button" class="mini" aria-label={`Edit task ${task.title}`} onclick={() => onedit(task)}>✎</button>{/if}
    </li>
  {/each}
</ul>

<style>
  ul {
    display: grid;
    gap: 1px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    border-radius: var(--r-item);
  }
  li:hover {
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 28px;
    padding: 3px 8px;
    color: var(--ink);
    font-size: 12.5px;
    cursor: pointer;
  }
  input {
    flex: none;
    width: auto;
    margin: 0;
  }
  .dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 999px;
  }
  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .flag,
  .due {
    flex: none;
    color: var(--muted);
    font: 500 11px/1 var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  .flag {
    color: var(--warning);
    font-family: var(--font-ui);
  }
  .done .title {
    color: var(--subtle);
    text-decoration: line-through;
  }
  .mini {
    width: 24px;
    height: 24px;
    margin-right: 2px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    opacity: 0;
  }
  li:hover .mini,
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
</style>
