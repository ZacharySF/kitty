<script lang="ts">
  import DatePicker from "../ui/DatePicker.svelte";
  import EditDrawer from "../ui/EditDrawer.svelte";
  import Select from "../ui/Select.svelte";
  import type { Item, Workspace } from "./types";

  /** Spreads study time for an exam over the days before it. An exam that has a plan asks to replace it. */
  let { data, exams, exam, disabled, change, onclose }: {
    data: Workspace;
    /** The exams still to come. */
    exams: Item[];
    exam: Item;
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    onclose: () => void;
  } = $props();
  const id = $props.id();

  // svelte-ignore state_referenced_locally
  let picked = $state(String(exam.id));
  // svelte-ignore state_referenced_locally
  let start = $state(data.stats.today);
  let hours = $state(3);
  let block = $state(60);
  let time = $state("17:00");
  let replace = $state(false);
  const planned = $derived(data.plans.some((item) => String(item.exam_id) === picked));

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const chosen = data.exams.find((item) => String(item.id) === picked);
    if (chosen && await change("/study/generate-plan", {
      exam_id: chosen.id, exam_revision: chosen.revision, start_date: start, minutes: Math.round(hours * 60),
      block_minutes: Number(block), local_time: time, replace: planned && replace,
    })) onclose();
  }
</script>

<EditDrawer title="Make a plan" closeLabel="Close plan" autofocus={false} {onclose}>
  <form {id} onsubmit={save}>
    <div class="field"><span>Exam</span><Select kind="list" label="Exam" options={exams.map((item) => ({ value: String(item.id), label: item.title ?? "", hint: item.exam_date }))} bind:value={picked} /></div>
    <div class="field"><label for="{id}-start">First day</label><DatePicker id="{id}-start" label="First day" required bind:value={start} /></div>
    <div class="trio">
      <label class="field">Hours in all<input type="number" min="0.25" max="168" step="0.25" required bind:value={hours} /></label>
      <label class="field">Minutes a day<input type="number" min="1" max="240" required bind:value={block} /></label>
      <label class="field">Start time<input type="time" required bind:value={time} /></label>
    </div>
    {#if planned}<label class="check"><input type="checkbox" required bind:checked={replace} />Replace the plan it has</label>{/if}
  </form>
  {#snippet footer()}
    <button type="button" class="button" onclick={onclose}>Cancel</button>
    <button type="submit" class="button primary" form={id} {disabled}>Save plan</button>
  {/snippet}
</EditDrawer>

<style>
  form {
    display: grid;
    gap: 14px;
  }
  .field {
    display: grid;
    gap: 6px;
    min-width: 0;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .field input {
    width: 100%;
    min-width: 0;
  }
  .trio {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 10px;
    cursor: pointer;
  }
</style>
