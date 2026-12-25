<script lang="ts">
  import EditDrawer from "../ui/EditDrawer.svelte";
  import Select from "../ui/Select.svelte";
  import { tickBox } from "../ui/tickBox";
  import { api } from "../api";
  import ColorField from "./ColorField.svelte";
  import EditorForm from "./EditorForm.svelte";
  import { calendarPaint, nextSlot, type Subject } from "./palette";
  import type { Cal } from "./types";

  /** Which calendars show, their names and colours, and the time zone the page reads in. */
  let { calendars, subjects, tz = $bindable(), pending, error, save, onclose }: {
    calendars: Cal[];
    subjects: Subject[];
    tz: string;
    pending: boolean;
    error: string;
    /** Runs a change and reloads; false when it failed. */
    save: (work: () => Promise<unknown>) => Promise<boolean>;
    onclose: () => void;
  } = $props();
  let editing = $state<Partial<Cal> | null>(null);

  async function send(path: string) {
    const { id, revision, name, color, subject_id, timezone, visible } = $state.snapshot(editing) as Partial<Cal>;
    if (await save(() => api(path, { id, revision, name, color, subject_id, timezone, visible: visible !== 0 }))) editing = null;
  }
</script>

{#if editing}
  <EditorForm title={editing.id ? "Edit calendar" : "New calendar"} closeLabel="Back to calendars" {pending} {error} onsave={() => void send("/calendar/calendars")}
    ondelete={editing.id && editing.id !== "personal" ? () => void send("/calendar/calendars/delete") : undefined} onclose={() => (editing = null)}>
    <label>Name<input required bind:value={editing.name} /></label>
    <ColorField {subjects} bind:subject={editing.subject_id}
      bind:color={() => editing?.color, (value) => editing && (editing.color = value ?? undefined)} />
    <label>Time zone<Select kind="timezone" label="Time zone" bind:value={editing.timezone} /></label>
  </EditorForm>
{:else}
  <EditDrawer title="Calendars" docked {onclose}>
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    <ul>
      {#each calendars as calendar (calendar.id)}
        <li>
          <label><input type="checkbox" checked={!!calendar.visible} disabled={pending}
            onchange={(event) => tickBox(event, save(() => api("/calendar/calendars", { id: calendar.id, revision: calendar.revision, visible: !calendar.visible })), () => !!calendar.visible)} />
            <i style:background={calendarPaint(calendar, subjects).color}></i><span>{calendar.name}</span></label>
          <button type="button" class="text-button" aria-label={`Edit ${calendar.name}`} onclick={() => (editing = { ...calendar })}>Edit</button>
        </li>
      {/each}
    </ul>
    <button type="button" class="text-button new"
      onclick={() => (editing = { name: "", color: nextSlot(calendars.length), subject_id: null, timezone: tz, visible: 1 })}>New calendar</button>
    <label class="zone">Show times in<Select kind="timezone" label="Show times in" bind:value={tz} /></label>
  </EditDrawer>
{/if}

<style>
  .error-banner {
    margin: 0;
  }
  ul {
    margin: -10px 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 42px;
    border-bottom: 1px solid var(--hairline);
  }
  li label {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: var(--control-h);
  }
  li span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  li i {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
  }
  .new {
    align-self: start;
  }
  .zone {
    display: grid;
    gap: 6px;
    margin-top: 8px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
</style>
