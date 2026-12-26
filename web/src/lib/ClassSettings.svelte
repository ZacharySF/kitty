<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import { createClass, loadClasses, type NoteClass } from "./noteClasses";

  /** Settings → Advanced, classes: what notes, sheets and calendars are filed under, each with its name and colour. */
  let classes = $state<NoteClass[] | null>(null);
  let error = $state("");
  let busy = $state(false);
  let name = $state("");
  const uid = $props.id();

  async function refresh() {
    try { classes = await loadClasses(true); }
    catch (cause) { error = (cause as Error).message; }
  }
  onMount(() => { void refresh(); });

  async function run(action: () => Promise<unknown>) {
    if (busy) return false;
    busy = true; error = "";
    try { await action(); }
    catch (cause) { error = (cause as Error).message; }
    await refresh();
    busy = false;
    return !error;
  }
  const save = ({ id, revision, name, color }: NoteClass, part: Partial<NoteClass>) => run(() => api("/study/subjects", { action: "save", id, revision, name, color, ...part }));
  /** A field shows what stands again when its change is refused. */
  async function rename(field: HTMLInputElement, item: NoteClass) {
    if (field.value !== item.name && !(await save(item, { name: field.value }))) field.value = item.name;
  }
  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (name.trim() && (await run(() => createClass(name)))) name = "";
  }
  function remove(item: NoteClass) {
    if (window.confirm(`Delete ${item.name}? What is filed under it stays, without a class.`)) void run(() => api("/study/subjects", { action: "delete", id: item.id, revision: item.revision }));
  }
</script>

<section class="set-group" aria-label="Classes">
  <div class="set-head"><h2>Classes</h2></div>
  {#if classes}
    <ul class="rows" aria-label="Your classes">
      {#each classes as item (item.id)}
        <li class="set-row">
          <input type="color" aria-label={`Colour of ${item.name}`} value={item.color} disabled={busy} onchange={(event) => void save(item, { color: event.currentTarget.value })} />
          <input class="name" aria-label={`Name of ${item.name}`} value={item.name} maxlength="250" onchange={(event) => void rename(event.currentTarget, item)}
            onkeydown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
          <span class="set-end"><button type="button" class="text-button" disabled={busy} aria-label={`Delete ${item.name}`} onclick={() => remove(item)}>Delete</button></span>
        </li>
      {/each}
    </ul>
    <form class="set-row" aria-label="New class" onsubmit={create}>
      <label class="set-label" for={`${uid}-name`}>New class</label>
      <span class="set-end">
        <input id={`${uid}-name`} aria-label="New class name" placeholder="CHEM 117" bind:value={name} maxlength="250" />
        <button type="submit" class="button" disabled={busy || !name.trim()}>Add</button>
      </span>
    </form>
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>

<style>
  .name {
    flex: 1;
    min-width: 0;
    border-color: transparent;
    background: none;
    font-weight: 500;
  }
  .name:is(:hover, :focus) {
    border-color: var(--hairline);
  }
</style>
