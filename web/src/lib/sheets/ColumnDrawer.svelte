<script lang="ts">
  import { untrack } from "svelte";
  import SidePanel from "../SidePanel.svelte";
  import Select from "../ui/Select.svelte";
  import { COLUMN_TYPES, MAX_NAME, TYPE_LABELS, type SheetColumn, type SheetColumnType } from "../sheets";

  /** Every field of one column: its name, its type and (for dates) whether new rows get today. */
  let { column, error = "", busy = false, onsave, onclose }: {
    column: SheetColumn;
    error?: string;
    busy?: boolean;
    onsave: (patch: { name?: string; type?: SheetColumnType; default?: "today" | null }) => void;
    onclose: () => void;
  } = $props();

  const id = $props.id();
  // The fields start from the column as opened; the panel is keyed by column.
  let name = $state(untrack(() => column.name));
  let type = $state<string>(untrack(() => column.type));
  let today = $state(untrack(() => column.default === "today"));
  const typeOptions = COLUMN_TYPES.map(value => ({ value, label: TYPE_LABELS[value] }));

  function save(event: SubmitEvent) {
    event.preventDefault();
    const patch: { name?: string; type?: SheetColumnType; default?: "today" | null } = {};
    if (name.trim() !== column.name) patch.name = name.trim();
    if (type !== column.type) patch.type = type as SheetColumnType;
    const wanted = type === "date" && today ? "today" : null;
    if (type === "date" && wanted !== (type === column.type ? column.default : null)) patch.default = wanted;
    if (!Object.keys(patch).length) return onclose();
    onsave(patch);
  }
</script>

<SidePanel title="Column" {onclose}>
  <form id={`${id}-form`} onsubmit={save}>
    <label class="field">Name<input bind:value={name} required maxlength={MAX_NAME} autocomplete="off" /></label>
    <div class="field"><span>Type</span><Select label="Column type" options={typeOptions} bind:value={type} /></div>
    {#if type === "date"}<label class="check"><input type="checkbox" bind:checked={today} />New rows get today's date</label>{/if}
    {#if error}<p class="problem" role="alert">{error}</p>{/if}
  </form>
  {#snippet footer()}
    <button type="button" class="button" onclick={onclose}>Cancel</button>
    <button type="submit" class="button primary" form={`${id}-form`} disabled={busy || !name.trim()}>Save</button>
  {/snippet}
</SidePanel>
