<script lang="ts">
  import { onMount } from "svelte";
  import Select from "./ui/Select.svelte";
  import { loadClasses, type NoteClass } from "./noteClasses";

  /** A note's class (study subject): the themed list, with "No class" first. */
  let { value = null, onchange, kind = "list" }: {
    value?: number | null;
    onchange: (subjectId: number | null) => void;
    kind?: "list" | "auto";
  } = $props();
  let classes = $state<NoteClass[]>([]);
  const options = $derived([
    { value: "", label: "No class" },
    ...classes.map(item => ({ value: String(item.id), label: item.name, color: item.color ?? undefined })),
  ]);
  onMount(() => { loadClasses().then(found => { classes = found; }).catch(() => { /* Only "No class" to offer. */ }); });
</script>

<Select label="Class" {kind} value={value === null ? "" : String(value)} {options}
  onchange={next => onchange(next ? Number(next) : null)} />
