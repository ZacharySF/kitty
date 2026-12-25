<script lang="ts">
  import { upNext } from "../../upNext.svelte";
  import { whenLabel } from "../../upNext";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** What is due, ticked off in place, and a line to add one for today. */
  let { card, rows, onview }: CardProps = $props();
  let title = $state("");
  const due = $derived(upNext.rows.filter((row) => row.task || row.reminder));
  /** The line to add one takes a row. */
  const fits = $derived(Math.max(1, rows - 1));
  async function add(event: SubmitEvent) {
    event.preventDefault();
    const text = title.trim();
    if (!text) return;
    title = "";
    if (!await upNext.add(text)) title = text;
  }
</script>

<HomeCard {card} note={due.length > fits ? `${due.length - fits} more` : ""} error={upNext.error} onopen={() => onview("calendar")}>
  <ul>
    {#each due.slice(0, fits) as row (row.key)}
      <li>
        <input type="checkbox" aria-label={`Done: ${row.title}`} checked={upNext.busy.has(row.key)} disabled={upNext.busy.has(row.key)} onchange={() => void upNext.finish(row)} />
        <span class="name">{row.title}</span><small class:late={row.overdue}>{whenLabel(row, upNext.now)}</small>
      </li>
    {/each}
  </ul>
  <form class="foot" onsubmit={add}><input bind:value={title} placeholder={due.length ? "Add a task for today" : "Nothing due. Add a task"} aria-label="Add a task for today" autocomplete="off" /></form>
</HomeCard>

<style>
  form input {
    width: 100%;
  }
  .late {
    color: var(--warning);
  }
</style>
