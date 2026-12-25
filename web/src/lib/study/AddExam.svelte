<script lang="ts">
  import Icon from "../Icon.svelte";
  import DatePicker from "../ui/DatePicker.svelte";
  import QuickAdd from "../ui/QuickAdd.svelte";
  import Select from "../ui/Select.svelte";
  import { deviceZone } from "../studyTimer.svelte";
  import { addDays, shortDay } from "./planning";
  import type { Item, Workspace } from "./types";

  /** Plans' one primary action: an exam's name, its day and its class. */
  let { data, subjectId, change, onmore }: {
    data: Workspace;
    subjectId: string;
    change: (path: string, body: unknown) => Promise<boolean>;
    /** Hands what is typed to the full editor. */
    onmore: (defaults: Partial<Item>) => void;
  } = $props();
  const id = $props.id();

  let picked = $state("");
  const date = $derived(picked || addDays(data.stats.today, 7));
  /** The class on screen until another is chosen. */
  let subject = $derived(subjectId);
  const subjects = $derived([{ value: "", label: "No class" }, ...data.subjects.map((item) => ({ value: String(item.id), label: item.name ?? "", color: item.color }))]);
  const fields = $derived({ exam_date: date, subject_id: subject ? Number(subject) : null });

  async function save(title: string) {
    const saved = await change("/study/exams", { action: "save", title, ...fields, timezone: deviceZone, notes: "" });
    if (saved) picked = "";
    return saved;
  }
</script>

<QuickAdd label="Add exam" placeholder="Organic chemistry midterm" onsave={save} onmore={(title) => onmore({ title, ...fields })}>
  {#snippet trigger(props)}<button type="button" class="button primary" aria-label="Add exam" {...props}><Icon name="plus" size={15} /><span>Add exam</span></button>{/snippet}
  {#snippet chips()}
    <DatePicker id="{id}-date" label="Exam date" display={shortDay(date)} look="button" action="today" bind:value={() => date, (next) => (picked = next)} />
    <Select kind="list" label="Exam class" options={subjects} bind:value={subject} />
  {/snippet}
</QuickAdd>

<style>
  /* A phone's header has room for the plus alone. */
  @media (max-width: 760px) {
    button span {
      display: none;
    }
  }
</style>
