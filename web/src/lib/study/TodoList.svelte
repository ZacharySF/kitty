<script lang="ts">
  import Icon from "../Icon.svelte";
  import { tickBox } from "../ui/tickBox";
  import { classWords, dueWords, rankedTasks, subjectOf } from "./planning";
  import type { Collection, Item, Workspace } from "./types";

  /** To do: the open tasks of the chosen class, or of all, a line that writes the next one, and the finished ones behind a press. */
  let { data, subjectId, disabled, change, oncreate, onedit }: {
    data: Workspace;
    subjectId: string;
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    oncreate: (kind: Collection, fields: Record<string, unknown>) => Promise<boolean>;
    onedit: (kind: Collection, item: Item) => void;
  } = $props();

  const SHOWN = 8;
  /** Tasks ticked on this visit stay in place, struck through, so a slip can be undone. */
  let ticked = $state<number[]>([]);
  let all = $state(false);
  let showDone = $state(false);
  const mine = $derived(data.tasks.filter((task) => !subjectId || String(task.subject_id) === subjectId));
  const listed = (task: Item) => !task.done || ticked.includes(task.id);
  const tasks = $derived(rankedTasks(mine.filter(listed)));
  const finished = $derived(mine.filter((task) => !listed(task)).reverse());
  const shown = $derived(all ? tasks : tasks.slice(0, SHOWN));
  let title = $state("");
  let field = $state<HTMLInputElement>();

  /** T: writes the next task. */
  export function addTask() {
    field?.focus();
  }
  async function add(event: SubmitEvent) {
    event.preventDefault();
    const text = title.trim();
    if (!text) return;
    title = "";
    // One that is not saved goes back in front of what is typed since.
    if (!(await oncreate("tasks", { title: text, subject_id: subjectId ? Number(subjectId) : null, project_id: null, priority: "normal", due_date: null, done: false, checklist: [] }))) title = [text, title].filter(Boolean).join(" ");
  }
  const save = (task: Item, patch: Partial<Item>) => change("/study/tasks", { id: task.id, revision: task.revision, ...patch });
  function tick(task: Item) {
    if (!task.done) ticked = [...ticked, task.id];
    return save(task, { done: !task.done });
  }
</script>

{#snippet row(task: Item)}
  {@const owner = subjectOf(data, task.subject_id)}
  <li class:done={task.done}>
    <div class="row">
      <input type="checkbox" checked={task.done} {disabled} aria-label={task.title} onchange={(event) => tickBox(event, tick(task), () => !!task.done)} />
      <button type="button" class="title" title={task.title} aria-label={`Edit ${task.title}`} onclick={() => onedit("tasks", task)}>{task.title}</button>
      {#if owner && !subjectId}<span class="owner"><i style:background={owner.color}></i><span>{classWords(owner.name ?? "").code}</span></span>{/if}
      {#if task.due_date}<span class="due" class:now={task.due_date <= data.stats.today && !task.done}>{dueWords(task.due_date, data.stats.today)}</span>{/if}
    </div>
    {#if !task.done && task.checklist?.length}
      <div class="steps">
        {#each task.checklist as entry (entry.id)}
          <label class:done={entry.done}><input type="checkbox" checked={entry.done} {disabled}
            onchange={(event) => tickBox(event, save(task, { checklist: task.checklist?.map((item) => (item.id === entry.id ? { ...item, done: !item.done } : item)) }), () => entry.done)} /><span>{entry.text}</span></label>
        {/each}
      </div>
    {/if}
  </li>
{/snippet}

<section aria-labelledby="study-todo">
  <h2 id="study-todo">To do</h2>
  <ul>
    {#each shown as task (task.id)}{@render row(task)}{/each}
  </ul>
  {#if tasks.length > SHOWN}<button type="button" class="rest" onclick={() => (all = !all)}>{all ? "Show fewer" : `${tasks.length - SHOWN} more`}</button>{/if}
  <form onsubmit={add}>
    <Icon name="plus" size={18} />
    <input bind:this={field} bind:value={title} aria-label="Add a task" placeholder="Add a task" title="Add a task (T)" maxlength="500" autocomplete="off" />
  </form>
  {#if finished.length}
    <button type="button" class="rest" aria-expanded={showDone} onclick={() => (showDone = !showDone)}>{finished.length} done</button>
    {#if showDone}<ul>{#each finished as task (task.id)}{@render row(task)}{/each}</ul>{/if}
  {/if}
</section>


<style>
  h2 {
    margin: 0 0 6px;
    font: 600 15px / 1.3 var(--font-ui);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li,
  form {
    border-bottom: 1px solid var(--hairline);
  }
  form {
    border-bottom: 0;
  }
  .row,
  form {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
  }
  input[type="checkbox"] {
    width: 18px;
    min-width: 18px;
    max-width: 18px;
    height: 18px;
    min-height: 18px;
    max-height: 18px;
    border-radius: min(50%, calc(var(--r-panel) * 99));
  }
  .title {
    flex: 0 1 auto;
    align-self: stretch;
    min-width: 0;
    padding: 0;
    overflow: hidden;
    background: none;
    font-size: 15px;
    font-weight: 500;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .owner {
    display: flex;
    align-items: center;
    flex: none;
    gap: 7px;
    min-width: 0;
    max-width: 40%;
    color: var(--subtle);
    font-size: 13px;
    white-space: nowrap;
  }
  .owner span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  i {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: min(50%, calc(var(--r-panel) * 99));
  }
  .due {
    flex: none;
    margin-left: auto;
    color: var(--muted);
    font-size: 13px;
  }
  .now {
    color: var(--warning);
  }
  .steps {
    display: grid;
    gap: 2px;
    padding: 0 0 10px 30px;
  }
  .steps label {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 30px;
    color: var(--muted);
    font-size: 14px;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .done :is(.title, .due),
  label.done {
    color: var(--subtle);
    text-decoration: line-through;
  }
  .rest {
    min-height: 40px;
    padding: 0 0 0 30px;
    background: none;
    color: var(--muted);
    font-size: 13.5px;
  }
  .rest:hover {
    color: var(--ink);
  }
  form {
    color: var(--subtle);
  }
  form:focus-within {
    color: var(--accent);
  }
  /* Outranks the shared field: a line of the list, not a box. */
  :global(:root body) form input:not([type="checkbox"]) {
    flex: 1;
    min-width: 0;
    height: 44px;
    padding: 0;
    border: 0;
    background: none;
    font-size: 15px;
    outline: none;
  }
</style>
