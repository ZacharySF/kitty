<script lang="ts">
  import Icon from "../Icon.svelte";
  import type { Acts } from "./acts";
  import { dateAt } from "./dates";
  import EventDelete from "./EventDelete.svelte";
  import { taskKey } from "./eventDelete";
  import MiniMonth from "./MiniMonth.svelte";
  import TaskCheck from "./TaskCheck.svelte";
  import type { CalendarTask } from "./types";

  /** Beside the page: a month to jump about in, and the tasks without a time, to drag onto one. */
  let { selected, today, tasks, acts, onpick, onhold, onclose }: {
    selected: string;
    today: string;
    /** Null while the view lists them itself. */
    tasks: CalendarTask[] | null;
    acts: Acts;
    onpick: (day: string) => void;
    /** A press on a task, which may become a drag. */
    onhold: (of: string, press: PointerEvent) => void;
    /** Absent beside a wide page, where its key folds it. */
    onclose?: () => void;
  } = $props();
  const short = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
</script>

<aside aria-label="Side panel">
  {#if onclose}<button type="button" class="icon-button close" aria-label="Close side panel" onclick={onclose}><Icon name="close" size={15} /></button>{/if}
  <MiniMonth {selected} {today} {onpick} />
  {#if tasks}
    <section aria-label="Tasks to schedule">
      <h3>Tasks to schedule</h3>
      {#each tasks as task (task.id)}
        {@const of = taskKey(task)}
        <!-- svelte-ignore a11y_no_static_element_interactions (the keyboard gives it a time in its editor) -->
        <div class="tray" class:done={task.status === "done"} class:picked={acts.picked === of} data-event={of} role="group" aria-label={task.title} title="Drag onto a time"
          onpointerdown={(press) => { if (!(press.target as Element).closest(".task-check, .event-x")) onhold(of, press); }}>
          <TaskCheck {task} ontoggle={() => acts.tick(task)} />
          <button type="button" onclick={(click) => acts.open(of, click)}><span>{task.title}</span>{#if task.due}<small class:late={task.due < today}>{short.format(dateAt(task.due))}</small>{/if}</button>
          <EventDelete title={task.title} ondelete={() => acts.remove(of)} />
        </div>
      {:else}<p>None</p>{/each}
    </section>
  {/if}
</aside>

<style>
  .close {
    display: grid;
    margin: 0 0 6px auto;
  }
  section {
    margin-top: 22px;
  }
  h3 {
    margin: 0 0 6px;
  }
  p {
    margin: 0;
    color: var(--muted);
  }
  /* A finger scrolls the list up and down, and drags a task out of it sideways. */
  .tray {
    --task-box: 14px;
    position: relative;
    display: flex;
    align-items: center;
    min-height: 34px;
    touch-action: pan-y;
    user-select: none;
  }
  .tray:hover {
    background: var(--wash);
  }
  .tray > button:not(:global(.event-x)) {
    display: flex;
    flex: 1;
    align-items: center;
    align-self: stretch;
    gap: 9px;
    min-width: 0;
    padding: 0 0 0 9px;
    background: none;
    text-align: left;
  }
  span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .late {
    color: var(--warning);
  }
  .done span {
    color: var(--muted);
    text-decoration: line-through;
  }
  .picked {
    outline: 2px solid var(--ink);
    outline-offset: -2px;
  }
</style>
