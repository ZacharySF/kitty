<script lang="ts">
  import Icon from "../Icon.svelte";
  import { activeModules } from "../modules.svelte";
  import Select from "../ui/Select.svelte";
  import { AUTO_CHOICES, emptyMeasure, type MeasureAuto, type MeasureDraft } from "./goals";

  /** A goal's measures: a name, a target and a unit, counted by hand or from what rika! already holds. */
  let { measures = $bindable() }: { measures: MeasureDraft[] } = $props();
  /** Math is offered while it is on, and stays with a measure that counts it already. */
  const counts = (row: MeasureDraft) => [{ value: "", label: "By hand" }, ...AUTO_CHOICES
    .filter(({ value }) => value !== "math_mastered" || row.auto === value || activeModules.enabled.includes("math")).map(({ value, label }) => ({ value, label }))];

  function count(row: MeasureDraft, value: string) {
    const choice = AUTO_CHOICES.find((item) => item.value === value);
    // A fresh automatic row takes its name and unit from what it counts.
    if (choice && !row.label.trim()) row.label = choice.label;
    if (choice && !row.unit.trim()) row.unit = choice.unit;
    row.auto = (value || null) as MeasureAuto;
  }
</script>

<fieldset>
  <legend class="section-head">Measures</legend>
  {#each measures as row, index (index)}
    {@const name = row.label.trim() || `Measure ${index + 1}`}
    <div class="row" role="group" aria-label={name}>
      <input data-measure-name aria-label="Name" placeholder="Name" bind:value={row.label} />
      <button type="button" class="icon-button" aria-label={`Remove ${name}`} title="Remove" onclick={() => (measures = measures.filter((_, at) => at !== index))}><Icon name="close" size={14} /></button>
      <div class="numbers">
        <div class="counted"><span>Counted</span><Select label={`How ${name} is counted`} kind="list" value={row.auto ?? ""} options={counts(row)} onchange={(value) => count(row, value)} /></div>
        {#if !row.auto}<label>Now<input type="number" min="0" step="any" inputmode="decimal" value={row.current} oninput={(event) => (row.current = event.currentTarget.value)} /></label>{/if}
        <label>Target<input type="number" min="0" step="any" inputmode="decimal" value={row.target} oninput={(event) => (row.target = event.currentTarget.value)} /></label>
        <label>Unit<input bind:value={row.unit} /></label>
      </div>
    </div>
  {/each}
  <button type="button" class="text-button" onclick={() => (measures = [...measures, emptyMeasure()])}><Icon name="plus" size={14} />Add measure</button>
</fieldset>

<style>
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px 4px;
    padding-block: 10px 14px;
    border-bottom: 1px solid var(--hairline);
  }
  .numbers {
    display: flex;
    grid-column: 1 / -1;
    gap: 8px;
  }
  .numbers > * {
    flex: 1 1 0;
    min-width: 0;
  }
  .numbers > .counted {
    display: grid;
    flex: 2 1 0;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  input[type="number"] {
    appearance: textfield;
  }
  input[type="number"]::-webkit-inner-spin-button {
    display: none;
  }
  .text-button {
    margin-top: 8px;
    color: var(--muted);
  }
  .text-button:hover {
    color: var(--ink);
    text-decoration: none;
  }
</style>
