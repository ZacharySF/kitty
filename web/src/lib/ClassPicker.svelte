<script lang="ts">
  import { onMount } from "svelte";
  import Select from "./ui/Select.svelte";
  import { loadClasses, type NoteClass } from "./noteClasses";

  /** A note's class (study subject): the themed list, with "No class" first. `chip` is the quiet form under a title. */
  let { value = null, onchange, variant = "field" }: {
    value?: number | null;
    onchange: (subjectId: number | null) => void;
    variant?: "field" | "chip";
  } = $props();
  let classes = $state<NoteClass[]>([]);
  const options = $derived([
    { value: "", label: "No class" },
    ...classes.map(item => ({ value: String(item.id), label: item.name, color: item.color ?? undefined })),
  ]);
  onMount(() => { loadClasses().then(found => { classes = found; }).catch(() => { /* Only "No class" to offer. */ }); });
</script>

<div class="class-picker {variant}" class:none={value === null} style:--class={classes.find((item) => item.id === value)?.color}>
  <Select label="Class" kind="list" value={value === null ? "" : String(value)} {options}
    onchange={next => onchange(next ? Number(next) : null)} />
</div>

<style>
  .class-picker { display: inline-flex; min-width: 0; max-width: 100%; }
  .field :global(.select-trigger) { flex: 1; }
  /* A pill in the class's colour; without a class, a quiet way to choose one. */
  .chip :global(.select-trigger) { min-width: 0; height: 28px; padding: 0 11px; border-color: transparent; border-radius: 99px; background: color-mix(in srgb, var(--class, var(--ink)) 18%, transparent); font-size: 13.5px; font-weight: 500; }
  .chip :global(.select-trigger .dot) { width: 8px; height: 8px; }
  .chip.none :global(.select-trigger) { background: none; padding-inline: 0; color: var(--subtle); }
  .chip.none :global(.select-trigger:hover) { color: var(--ink); }
</style>
