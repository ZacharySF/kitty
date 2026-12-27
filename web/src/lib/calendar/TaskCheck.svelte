<script lang="ts">
  import type { CalendarTask } from "./types";

  /**
   * A task's box: ticks it off, or reopens it. The press counts anywhere in the strip around the box, as high as its
   * row. A row can be dragged, and a hand that moves a few pixels while pressing would drag it instead: holding the
   * press back keeps the drag from starting.
   */
  let { task, color, ontoggle }: {
    task: Pick<CalendarTask, "title" | "status">;
    /** Its class's colour. */
    color?: string;
    ontoggle: () => void;
  } = $props();
  const done = $derived(task.status === "done");
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<label class="task-check" onmousedown={(event) => event.preventDefault()}>
  <input type="checkbox" checked={done} style:border-color={color} aria-label={`${done ? "Reopen" : "Complete"} ${task.title}`} onchange={ontoggle} />
</label>

<style>
  /* 8px of target on both sides, which take no room in the row. */
  .task-check {
    position: relative;
    z-index: 1;
    display: grid;
    flex: none;
    place-items: center;
    align-self: stretch;
    margin-inline: -8px;
    padding-inline: 8px;
    cursor: pointer;
  }
  /* `--task-box` makes it smaller, for a one-line row. */
  .task-check input {
    width: var(--task-box, 17px);
    min-width: var(--task-box, 17px);
    max-width: var(--task-box, 17px);
    height: var(--task-box, 17px);
    min-height: var(--task-box, 17px);
    max-height: var(--task-box, 17px);
  }
</style>
