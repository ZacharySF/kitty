<script lang="ts">
  import { untrack } from "svelte";
  import EditDrawer from "../ui/EditDrawer.svelte";
  import Select from "../ui/Select.svelte";
  import { COLUMN_TYPES, MAX_NAME, TYPE_LABELS, type SheetColumn, type SheetColumnType } from "../sheets";

  /** Every field of one column: its name, its type and (for dates) whether new rows get today. */
  let { column, error = "", busy = false, onsave, ondelete, onclose }: {
    column: SheetColumn;
    error?: string;
    busy?: boolean;
    onsave: (patch: { name?: string; type?: SheetColumnType; default?: "today" | null }) => void;
    ondelete: () => void;
    onclose: () => void;
  } = $props();

  const id = $props.id();
  // The fields start from the column as opened; the drawer is keyed by column.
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

<EditDrawer title="Column" meta={column.name} closeLabel="Close column" {onclose}>
  <form id={`${id}-form`} class="fields" onsubmit={save}>
    <label class="field">
      <span>Name</span>
      <input bind:value={name} required maxlength={MAX_NAME} autocomplete="off" />
    </label>
    <div class="field">
      <span aria-hidden="true">Type</span>
      <Select label="Column type" options={typeOptions} bind:value={type} />
    </div>
    {#if type === "date"}
      <label class="check">
        <input type="checkbox" bind:checked={today} />
        <span>New rows get today's date</span>
      </label>
    {/if}
    {#if error}<p class="problem" role="alert">{error}</p>{/if}
  </form>
  {#snippet footer()}
    <button type="button" class="pill danger" disabled={busy} onclick={ondelete}>Delete column</button>
    <span class="grow"></span>
    <button type="button" class="pill" onclick={onclose}>Cancel</button>
    <button type="submit" class="pill primary" form={`${id}-form`} disabled={busy || !name.trim()}>Save changes</button>
  {/snippet}
</EditDrawer>

<style>
  .fields {
    display: grid;
    gap: 14px;
  }
  .field {
    display: grid;
    gap: 6px;
  }
  .field > span {
    font-size: var(--fs-label);
    font-weight: 600;
    color: var(--muted);
  }
  .field input {
    height: var(--control-h);
    min-width: 0;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 24px;
  }
  .problem {
    margin: 0;
    color: var(--error);
  }
  .grow {
    flex: 1;
  }
  .pill {
    min-height: var(--control-h);
  }
  .danger {
    color: var(--error);
  }
</style>
