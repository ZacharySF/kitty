<script lang="ts">
  import AddReminder from "./AddReminder.svelte";
  import type { Reminder } from "./board";
  import Panel from "./Panel.svelte";
  import ReminderRow from "./ReminderRow.svelte";
  import type { Run } from "./run";
  let { reminders, run, onopen, onclose }: { reminders: Reminder[]; run: Run; onopen: (job: number) => void; onclose: () => void } = $props();
</script>

<Panel title="Reminders" {onclose}>
  <AddReminder {run} />
  {#if reminders.length}
    <ul>{#each reminders as item (item.id)}<ReminderRow {item} {run} ontitle={item.job_id ? () => onopen(item.job_id!) : undefined} />{/each}</ul>
  {:else}<p class="muted">Nothing to remember.</p>{/if}
</Panel>

<style>
  ul {
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
  }
  p {
    margin: 18px 0 0;
  }
</style>
