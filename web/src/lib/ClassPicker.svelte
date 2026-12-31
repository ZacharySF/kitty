<script lang="ts">
  import { onMount } from "svelte";
  import Select from "./ui/Select.svelte";
  import { createClass, loadClasses, newCourses, type NoteClass } from "./noteClasses";
  import { wardrobe } from "./themes/wardrobe.svelte";

  /**
   * A note's class: the themed list with "No class" first, your classes, then the courses in Cram that are not among them
   * yet; one that is picked, or a name that is typed, becomes a class. `chip` is the quiet form under a title.
   */
  let { value = null, onchange, variant = "field" }: {
    value?: number | null;
    onchange: (subjectId: number | null) => void;
    variant?: "field" | "chip";
  } = $props();
  let classes = $state<NoteClass[]>([]);
  let courses = $state<string[]>([]);
  let error = $state("");
  /** The classes as the theme shows them. */
  const shown = $derived(wardrobe.dress(classes));
  const options = $derived([
    { value: "", label: "No class" },
    ...shown.map(item => ({ value: String(item.id), label: item.name, color: item.color })),
    ...courses.map((title) => ({ value: `cram ${title}`, label: title, hint: "Cram" })),
  ]);
  onMount(() => { loadClasses().then(found => { classes = found; }).catch(() => { /* Only "No class" to offer. */ }); });
  /** Cram is asked only when somebody looks. */
  async function opened() {
    try {
      classes = await loadClasses(true);
      courses = await newCourses(classes);
    } catch { /* What was there stays. */ }
  }
  function choose(next: string) {
    error = "";
    if (next.startsWith("cram ")) void make(next.slice(5));
    else onchange(next ? Number(next) : null);
  }
  async function make(name: string) {
    error = "";
    try {
      const made = await createClass(name);
      classes = await loadClasses();
      courses = courses.filter((title) => title !== name);
      onchange(made.id);
    } catch (cause) { error = (cause as Error).message; }
  }
</script>

<div class="class-picker {variant}" class:none={value === null} style:--class={shown.find((item) => item.id === value)?.color}>
  <Select label="Class" kind="search" bind:value={() => value === null ? "" : String(value), choose} {options}
    onopen={() => void opened()} oncreate={(name) => void make(name)} createLabel={(name) => `Add “${name}”`} />
  {#if error}<small role="alert">{error}</small>{/if}
</div>

<style>
  .class-picker { display: inline-flex; align-items: center; gap: 8px; min-width: 0; max-width: 100%; }
  .field :global(.select-trigger) { flex: 1; }
  /* A pill in the class's colour; without a class, a quiet way to choose one. */
  .chip :global(.select-trigger) { min-width: 0; height: 28px; padding: 0 11px; border-color: transparent; border-radius: 99px; background: color-mix(in srgb, var(--class, var(--ink)) 18%, transparent); font-size: 13.5px; font-weight: 500; }
  .chip :global(.select-trigger .dot) { width: 8px; height: 8px; }
  .chip.none :global(.select-trigger) { background: none; padding-inline: 0; color: var(--subtle); }
  .chip.none :global(.select-trigger:is(:hover, [aria-expanded="true"])) { border-color: transparent; color: var(--ink); }
</style>
