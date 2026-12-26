<script lang="ts">
  import Icon from "../Icon.svelte";
  import type { Desk } from "./desk.svelte";
  import Field from "./Field.svelte";
  import { addressed, split } from "./parts";
  import Problems from "./Problems.svelte";
  import type { Group } from "./types";
  import Writer from "./Writer.svelte";

  /** One row of skills: its label and what it lists. `alone`: the only row of its section, which stays. */
  let { desk, group, alone = false }: { desk: Desk; group: Group; alone?: boolean } = $props();
  const open = $derived(desk.is("group", group.at));
  const found = $derived(desk.about(group.at));
  const seen = $derived(desk.seen.get(addressed(group.at)));
  const items = $derived([...group.at, "items"]);
  const label = $derived([...group.at, "label"]);
</script>

<div class="group part" class:open data-line={addressed(group.at)}>
  {#if open}
    <Field label="Label" value={group.label} waiting={desk.waiting(label)} ontext={(text) => desk.write(label, text)} ondone={() => desk.select(null)} />
    <div class="skills"><Writer value={group.items.join(", ")} waiting={desk.waiting(items)} loose label="Skills" ontext={(text) => { if (split(text).length) desk.write(items, split(text)); }} ondone={() => desk.select(null)} /></div>
    {#if !alone}<button type="button" class="icon-button" aria-label="Delete this row" title="Delete" onclick={() => { desk.select(null); void desk.step({ do: "remove", at: group.at }); }}><Icon name="trash" size={15} /></button>{/if}
  {:else}
    <button type="button" class="say" onclick={() => desk.select({ kind: "group", id: addressed(group.at) })}><b>{group.label}</b> {group.items.join(", ")}</button>
    {#if seen !== undefined}<span class="seen" title="Simulated recruiters who read part of this line">{Math.round(seen * 100)}%</span>{/if}
  {/if}
  <div class="told"><Problems {desk} {found} /></div>
</div>

<style>
  .group {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0 8px;
  }
  .open {
    gap: 8px;
  }
  .open > :global(label),
  .skills,
  .told {
    grid-column: 1 / -1;
  }
  .open:has(.icon-button) .skills {
    grid-column: 1;
  }
  .told:empty {
    display: none;
  }
  b {
    margin-right: 4px;
    font-weight: 600;
  }
</style>
