<script lang="ts">
  import { api } from "../api";
  import { USUAL } from "./board";
  import type { Run } from "./run";

  /** One line: what, which day, and for an interview the time. */
  let { run, job, status }: { run: Run; job?: number; status?: string } = $props();
  const usual = $derived(status ? (USUAL[status] ?? "Follow up") : "");
  let note = $state("");
  let day = $state("");
  let time = $state("");
  async function add(event: SubmitEvent) {
    event.preventDefault();
    const added = await run(() => api("/reminders", { note: note.trim() || usual, date: new Date(`${day}T${time || "12:00"}`).toISOString(), ...(job ? { job_id: job } : {}) }));
    if (added) note = day = time = "";
  }
</script>

<form onsubmit={add}>
  <input class="what" aria-label="New reminder" bind:value={note} maxlength="20000" required={!usual} placeholder={usual || "Remind me to…"} />
  <input type="date" aria-label="Day" required bind:value={day} />
  {#if status === "interview"}<input type="time" aria-label="Time" bind:value={time} />{/if}
  <button class="button">Add</button>
</form>

<style>
  form {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
  }
  input {
    flex: 0 1 134px;
    min-width: 0;
  }
  input[type="time"] {
    flex-basis: 104px;
  }
  .what {
    flex: 1 1 130px;
  }
</style>
