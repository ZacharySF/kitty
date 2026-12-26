<script lang="ts">
  import Popover from "../ui/Popover.svelte";
  import Select from "../ui/Select.svelte";
  import type { Desk } from "./desk.svelte";
  import type { Doc } from "./types";

  /** The look every resume that shares it has: the typeface and layout, how tight it is set, and which dates it prints. */
  let { desk, doc }: { desk: Desk; doc: Doc } = $props();
  let open = $state(false);
  const look = $derived(doc.look);
  const house = $derived(look.template === "house");
  const reach = $derived(doc.top.layout[0] === doc.id ? 1 : (desk.start?.versions.length ?? 1));
  const spacing = $derived([...doc.top.layout, "spacing"]);
  const set = (key: string, value: unknown) => desk.write([...doc.top.layout, key], value);
</script>

<Popover bind:open label="Format" placement="top-end">
  {#snippet trigger(props)}<button type="button" class="quiet choice" {...props}>Format</button>{/snippet}
  <div class="format">
    {#if reach > 1}<p>Changes all {reach} resumes</p>{/if}
    <div class="row"><span>Look</span><Select label="Look" kind="list" value={look.template} options={(desk.start?.looks ?? []).map((name) => ({ value: name, label: name[0].toUpperCase() + name.slice(1) }))} onchange={(name) => set("template", name)} /></div>
    <label class="row"><span>Spacing</span><input type="range" min="0" max="1" step="0.05" value={desk.newest(spacing, String(look.spacing ?? 0.5))} oninput={(event) => set("spacing", event.currentTarget.value)} /></label>
    <div class="row"><span>Dates</span><Select label="Dates" kind="segments" value={look.dates || (house ? "none" : "right")} options={[{ value: "right", label: "All" }, { value: "jobs", label: "Jobs only" }, ...(house ? [{ value: "none", label: "None" }] : [])]} onchange={(dates) => set("dates", dates)} /></div>
  </div>
</Popover>

<style>
  .format {
    display: grid;
    gap: 12px;
    width: 292px;
    padding: 4px;
  }
  p {
    margin: 0;
    font-size: var(--fs-control);
  }
  .row {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
  }
  .row > span {
    color: var(--muted);
    font-size: var(--fs-control);
  }
  input {
    width: 100%;
    padding: 0;
  }
</style>
