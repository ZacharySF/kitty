<script lang="ts">
  import TaskMapAction from "../TaskMapAction.svelte";
  import Select from "../ui/Select.svelte";
  import Grown from "./Grown.svelte";
  import { spanOf } from "./items";
  import Line from "./Line.svelte";
  import { calendarPaint } from "./palette";
  import type { Place } from "./place";
  import type { Records } from "./records.svelte";
  import { REPEATS } from "./repeat";
  import TaskCheck from "./TaskCheck.svelte";
  import { Typed } from "./typed.svelte";
  import type { CalendarTask } from "./types";
  import { readWhen, sayWhen } from "./when";

  /** A to-do that opened where it stands: like an event (EventCard.svelte), with its box beside its name. */
  let { task, records, zone, today, color, place, focus, ontick, ondelete, onclosed }: {
    task: CalendarTask;
    records: Records;
    zone: string;
    today: string;
    color: string;
    place: Place;
    focus: boolean;
    ontick: () => void;
    ondelete: () => void;
    onclosed: () => void;
  } = $props();
  let card = $state<Grown>();
  export const close = () => card!.close();
  export const focusField = () => card!.focusField();

  const { calendars, subjects } = $derived(records.data);
  /** What is done is history: its repeat belongs to the next one. */
  const finished = $derived(task.status === "done");
  const span = $derived({ start: task.due && spanOf({ start: task.due, end: task.due }, zone).start, end: null });
  const day = (iso: string) => sayWhen({ start: iso, end: null }, "", today);

  type Name = "title" | "due" | "description" | "repeat_interval" | "repeat_until" | "project" | "tags";
  const said = $derived<Record<Name, string>>({
    title: task.title,
    due: sayWhen(span, "", today),
    description: task.description,
    repeat_interval: String(task.repeat_interval),
    repeat_until: day(task.repeat_until),
    project: task.project,
    tags: task.tags.join(", "),
  });
  const typed = new Typed<Name>(() => said, leaveLine);
  /** What a line says as the task's value; undefined when it is not understood. */
  function read(name: Name, text: string): string | number | string[] | undefined {
    if (name === "title") return text || undefined;
    if (name === "due" || name === "repeat_until") return text && readWhen(text, span.start ? span : { start: today, end: null }, "")?.start.slice(0, name === "due" ? undefined : 10);
    if (name === "repeat_interval") return Number(text) >= 1 && Number.isInteger(Number(text)) ? Number(text) : undefined;
    return name === "tags" ? text.split(",").map((tag) => tag.trim()).filter(Boolean) : text;
  }
  function leaveLine(name: Name, text: string) {
    const value = read(name, text);
    if (value !== undefined) void keep({ [name]: value }, name);
    else if (name === "title") typed.drop(name);
  }

  let failed = false;
  let undo = $state<number | null>(null);
  async function keep(change: Partial<CalendarTask>, line?: Name) {
    failed = false;
    if (!records.data.tasks.some((one) => one.id === task.id)) return;
    const saved = await records.changeTask(task, change);
    if (!saved) { failed = true; return; }
    if (line) typed.drop(line);
    undo = saved.undo_id ?? null;
  }
  async function saving() {
    await records.settled();
    if (!failed) return true;
    failed = false;
    return false;
  }
  const PERIODS: Record<string, string> = { DAILY: "days", WEEKLY: "weeks", MONTHLY: "months", YEARLY: "years" };
</script>

<Grown bind:this={card} label="Task" {color} {place} {focus} deletable asking={false} {saving} ondrop={() => {}} {ondelete} {onclosed}>
  <div class="name"><TaskCheck {task} ontoggle={ontick} /><Line {typed} name="title" label="Name" big /></div>
  <Line {typed} name="due" label="Due" placeholder="No day" bad={read("due", typed.text("due")) === undefined} />
  <Line {typed} name="description" label="Note" placeholder="Note" long />
  {#snippet words()}
    {#if undo && records.undoId === undo}<button type="button" onclick={() => void records.undo(undo!)}>Undo</button>{/if}
  {/snippet}
  {#snippet rest()}
    <div class="row"><span>Repeats</span><Select label="Repeats" kind="list" value={task.repeat_frequency} disabled={finished} options={REPEATS}
      onchange={(repeat_frequency) => void keep(repeat_frequency ? { repeat_frequency } : { repeat_frequency, repeat_interval: 1, repeat_until: "" })} /></div>
    {#if task.repeat_frequency}
      <Line {typed} name="repeat_interval" label={`Every how many ${PERIODS[task.repeat_frequency]}`} caption={`Every … ${PERIODS[task.repeat_frequency]}`} locked={finished} bad={read("repeat_interval", typed.text("repeat_interval")) === undefined} />
      <Line {typed} name="repeat_until" label="Repeats until" caption="Until" placeholder="No end" locked={finished} bad={read("repeat_until", typed.text("repeat_until")) === undefined} />
    {/if}
    <div class="row"><span>Status</span><Select label="Status" kind="list" value={task.status} onchange={(status) => void keep({ status })}
      options={[{ value: "todo", label: "To do" }, { value: "doing", label: "In progress" }, { value: "done", label: "Done" }, { value: "cancelled", label: "Cancelled" }]} /></div>
    <div class="row"><span>Priority</span><Select label="Priority" kind="list" value={task.priority} onchange={(priority) => void keep({ priority })}
      options={[{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }, { value: "urgent", label: "Urgent" }]} /></div>
    {#if subjects.length}<div class="row"><span>Class</span><Select label="Class" kind="list" value={String(task.subject_id ?? "")} onchange={(value) => void keep({ subject_id: value ? Number(value) : null })}
      options={[{ value: "", label: "No class" }, ...subjects.map((one) => ({ value: String(one.id), label: one.name, color: one.color }))]} /></div>{/if}
    <div class="row"><span>Calendar</span><Select label="Calendar" kind="list" value={task.calendar_id} onchange={(calendar_id) => void keep({ calendar_id })}
      options={calendars.map((one) => ({ value: one.id, label: one.name, color: calendarPaint(one, subjects).color }))} /></div>
    <Line {typed} name="project" label="Project" caption="Project" />
    <Line {typed} name="tags" label="Tags" caption="Tags" placeholder="lab, chem" />
    <div class="row"><span>Time zone</span><Select kind="timezone" label="Time zone" value={task.timezone} onchange={(timezone) => void keep({ timezone })} /></div>
    <TaskMapAction task={{ id: task.id!, title: task.title }} />
  {/snippet}
</Grown>

<style>
  .name {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 10px;
    --task-box: 18px;
  }
  .name :global(.task-check) {
    align-self: start;
    height: 30px;
  }
  .name :global(.task-check input) {
    --press-fill: var(--on);
    --press-ink: var(--tone);
    border: 1px solid var(--on);
  }
</style>
