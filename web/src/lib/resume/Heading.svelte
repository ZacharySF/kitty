<script lang="ts">
  import type { Desk } from "./desk.svelte";
  import Field from "./Field.svelte";
  import { isProject, split } from "./parts";
  import type { Entry, Field as Name, Section } from "./types";

  /** The heading of a project, job or school, open for writing. Only what it has, or what one like it usually has. */
  let { desk, section, entry }: { desk: Desk; section: Section; entry: Entry } = $props();
  const FIELDS: [Name, string][] = [["title", "Title"], ["org", "Organisation"], ["tags", "Tools"], ["url", "Link"], ["location", "Place"], ["start", "From"], ["end", "To"], ["note", "Note"]];
  const DATES = ["start", "end"];

  const project = $derived(isProject(section));
  const dates = $derived(desk.doc?.look.dates ?? "");
  const undated = $derived(dates === "none" || (project && dates === "jobs"));
  const usual = $derived<string[]>(project ? ["title", "tags", "url"] : ["title", "org", "location"]);
  const shown = $derived(FIELDS.filter(([name]) => (DATES.includes(name) ? !undated : usual.includes(name) || entry.values[name].length > 0)));
  const text = (name: Name) => (name === "tags" ? entry.values.tags.join(", ") : entry.values[name]);
</script>

<div class="heading">
  {#each shown as [name, label] (name)}
    <Field {label} value={text(name)} late={DATES.includes(name)} waiting={desk.waiting(entry.fields[name])} placeholder={DATES.includes(name) ? "2026-05 or present" : ""}
      ontext={(next) => desk.write(entry.fields[name], name === "tags" ? split(next) : next)} ondone={() => desk.select(null)} />
  {/each}
  <button type="button" class="drop quiet choice" onclick={() => desk.dropEntry(section, entry)}>{entry.block ? "Take off this resume" : "Delete"}</button>
</div>

<style>
  .heading {
    display: grid;
    flex: 1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 12px;
    min-width: 0;
  }
  .heading > :global(:first-child) {
    grid-column: 1 / -1;
  }
  .drop {
    grid-column: 1 / -1;
    justify-self: start;
    margin-left: -9px;
  }
</style>
