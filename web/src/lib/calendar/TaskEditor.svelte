<script lang="ts">
  import { untrack } from "svelte";
  import CalendarDateTime from "../CalendarDateTime.svelte";
  import TaskMapAction from "../TaskMapAction.svelte";
  import Select from "../ui/Select.svelte";
  import { api } from "../api";
  import EditorForm from "./EditorForm.svelte";
  import { localInput } from "./dates";
  import { calendarPaint, type Subject } from "./palette";
  import { REPEATS } from "./repeat";
  import type { Cal, CalendarTask } from "./types";

  /** Every field of one task. */
  let { task, calendars, subjects, pending, error, resolveTime, save, ondelete, onclose }: {
    task: CalendarTask;
    calendars: Cal[];
    subjects: Subject[];
    pending: boolean;
    error: string;
    resolveTime: (wall: string, zone: string) => Promise<string>;
    save: (work: () => Promise<unknown>) => void;
    ondelete: () => void;
    onclose: () => void;
  } = $props();
  const original = untrack(() => $state.snapshot(task)) as CalendarTask;
  let form = $state({ ...original });
  let due = $state(original.due.length > 10 ? localInput(original.due, false, original.timezone) : original.due);
  /** A completed task is history: its repeat belongs to the next one. */
  const finished = original.status === "done";
  const PERIODS: Record<string, string> = { DAILY: "days", WEEKLY: "weeks", MONTHLY: "months", YEARLY: "years" };

  function submit(status = form.status) {
    save(async () => {
      const { id, revision, title, description, timezone, priority, tags, project, subject_id, calendar_id, repeat_frequency, repeat_interval, repeat_until } = $state.snapshot(form);
      const unmoved = original.due.length > 10 && timezone === original.timezone && due === localInput(original.due, false, timezone);
      return api<CalendarTask>("/calendar/tasks", {
        id, revision, title, description, timezone, priority, tags, project, calendar_id, repeat_frequency, status,
        due: due.length <= 10 ? due : unmoved ? original.due : await resolveTime(due, timezone),
        subject_id: subject_id ?? null,
        repeat_interval: repeat_frequency ? repeat_interval : 1,
        repeat_until: repeat_frequency ? repeat_until : "",
      });
    });
  }
</script>

<EditorForm title="Task" closeLabel="Close task" {pending} {error} onsave={() => submit()} {ondelete} {onclose}>
  <label>Title<input required bind:value={form.title} /></label>
  <CalendarDateTime label="Due" timed="optional" bind:value={due} />
  <label>Repeat<Select label="Repeat" kind="list" bind:value={form.repeat_frequency} disabled={finished} options={REPEATS} /></label>
  {#if form.repeat_frequency}
    <label>Every how many {PERIODS[form.repeat_frequency]}<input type="number" min="1" step="1" required bind:value={form.repeat_interval} disabled={finished} /></label>
    <CalendarDateTime label="Until" timed={false} bind:value={form.repeat_until} />
  {/if}
  <label>Notes<textarea rows="3" bind:value={form.description}></textarea></label>
  {#snippet more()}
    <label>Status<Select label="Status" kind="list" bind:value={form.status}
      options={[{ value: "todo", label: "To do" }, { value: "doing", label: "In progress" }, { value: "done", label: "Done" }, { value: "cancelled", label: "Cancelled" }]} /></label>
    <label>Priority<Select label="Priority" kind="list" bind:value={form.priority}
      options={[{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }, { value: "urgent", label: "Urgent" }]} /></label>
    <label>Calendar<Select label="Calendar" kind="list" bind:value={form.calendar_id}
      options={calendars.map((c) => ({ value: c.id, label: c.name, color: calendarPaint(c, subjects).color }))} /></label>
    {#if subjects.length}<label>Subject<Select label="Study subject" kind="list" value={String(form.subject_id ?? "")}
      onchange={(value) => (form.subject_id = value ? Number(value) : null)}
      options={[{ value: "", label: "No subject" }, ...subjects.map((s) => ({ value: String(s.id), label: s.name, color: s.color }))]} /></label>{/if}
    <label>Project<input bind:value={form.project} /></label>
    <label>Tags<input value={form.tags.join(", ")} placeholder="lab, chem"
      onchange={(event) => (form.tags = event.currentTarget.value.split(",").map((tag) => tag.trim()).filter(Boolean))} /></label>
    <label>Time zone<Select kind="timezone" label="Time zone" bind:value={form.timezone} /></label>
    {#if original.id}<TaskMapAction task={{ id: original.id, title: original.title }} />{/if}
  {/snippet}
  {#snippet actions()}
    <button type="button" class="button" disabled={pending} onclick={() => submit(finished ? "todo" : "done")}>{finished ? "Reopen" : "Complete"}</button>
  {/snippet}
</EditorForm>
