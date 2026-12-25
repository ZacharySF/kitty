<script lang="ts">
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import { tickBox } from "../ui/tickBox";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import { addDays, blockDay, blockMinutes, classWords, daysAway, daysBetween, dueWords, formatDay, hoursMinutes, shiftDays, shortDay, subjectOf, zonedInstant } from "./planning";
  import type { Collection, Item, Workspace } from "./types";

  /** Exams: a card each in its class's colour, nearest first, with what to do before it. */
  let { data, exams, disabled, change, confirm, fail, onedit, ondelete, onplan }: {
    data: Workspace;
    /** The exams to show, in order. */
    exams: Item[];
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    confirm: (message: string) => boolean;
    fail: (message: string) => void;
    onedit: (kind: Collection, item?: Item) => void;
    ondelete: (kind: Collection, item: Item) => Promise<boolean>;
    onplan: (exam: Item) => void;
  } = $props();

  const today = $derived(data.stats.today);
  const stepsOf = (exam: Item) => data.plans.filter((block) => block.exam_id === exam.id).sort((a, b) => a.start!.localeCompare(b.start!));
  /** A planned step is named after its exam, which its card already says. */
  const stepName = (block: Item, exam: Item) => (block.title === `Study: ${exam.title}` ? `Study ${hoursMinutes(blockMinutes(block))}` : block.title);
  let drafts = $state<Record<number, string>>({});

  /** A written step takes the first free day before the exam, for an hour at five. */
  async function add(event: SubmitEvent, exam: Item) {
    event.preventDefault();
    const title = drafts[exam.id]?.trim();
    if (!title || disabled) return;
    drafts[exam.id] = "";
    const taken = new Set(stepsOf(exam).map(blockDay));
    const left = Math.max(1, daysBetween(today, exam.exam_date!));
    const date = Array.from({ length: left }, (_, index) => addDays(today, index)).find((day) => !taken.has(day)) ?? today;
    const start = zonedInstant(date, "17:00", exam.timezone || "UTC");
    if (!(await change("/study/plan", { action: "save", exam_id: exam.id, subject_id: exam.subject_id ?? null, title, start, end: new Date(Date.parse(start) + 3_600_000).toISOString(), timezone: exam.timezone || "UTC", done: false }))) drafts[exam.id] = [title, drafts[exam.id]].filter(Boolean).join(" ");
  }
  /** Moves a step to another day at the same local time, keeping it before its exam. */
  async function move(block: Item, exam: Item, date: string) {
    if (date >= exam.exam_date!) return fail(`${exam.title} is on ${formatDay(exam.exam_date!, { day: "numeric", month: "short" })}; its steps end the day before.`);
    const by = daysBetween(blockDay(block), date);
    const zone = block.timezone || "UTC";
    await change("/study/plan", { id: block.id, revision: block.revision, start: shiftDays(block.start!, zone, by), end: shiftDays(block.end!, zone, by) });
  }
  async function toCalendar(block: Item) {
    if (!confirm("Add this step to your calendar?")) return;
    await change("/calendar/events", { title: block.title, start: block.start, end: block.end, timezone: block.timezone, all_day: false, source_key: `study-plan:${block.id}`, description: subjectOf(data, block.subject_id)?.name ?? "" });
  }
</script>

{#if exams.length}
  <ul class="exams" aria-label="Exams">
    {#each exams as exam (exam.id)}
      {@const left = daysBetween(today, exam.exam_date!)}
      {@const owner = subjectOf(data, exam.subject_id)}
      {@const steps = stepsOf(exam)}
      <li class="card" style:--k={owner?.color ?? "var(--subtle)"} aria-label={exam.title}>
        <div class="head">
          <button type="button" class="title" title="Edit exam" onclick={() => onedit("exams", exam)}>{exam.title}</button>
          <span class="more"><OverflowMenu label={`More for ${exam.title}`} items={[
            { label: "Edit", onselect: () => onedit("exams", exam) },
            ...(left > 0 ? [{ label: "Make a plan", onselect: () => onplan(exam) }] : []),
            { label: "Delete", danger: true, disabled, onselect: () => void ondelete("exams", exam) },
          ]} /></span>
        </div>
        <p>{owner ? `${classWords(owner.name ?? "").code}, ` : ""}{shortDay(exam.exam_date!)}</p>
        <strong class:soon={left >= 0 && left < 3}>{daysAway(left)}</strong>
        <ul class="steps" aria-label={`Steps for ${exam.title}`}>
          {#each steps as block (block.id)}
            {@const day = blockDay(block)}
            <li class:done={block.done}>
              <label><input type="checkbox" checked={block.done} {disabled} onchange={(event) => tickBox(event, change("/study/plan", { id: block.id, revision: block.revision, done: !block.done }), () => !!block.done)} /><span>{stepName(block, exam)}</span></label>
              <span class="more"><OverflowMenu label={`More for ${stepName(block, exam)}, ${shortDay(day)}`} items={[
                ...(day > today ? [{ label: "A day earlier", disabled, onselect: () => void move(block, exam, addDays(day, -1)) }] : []),
                { label: day < today ? "Move to today" : "A day later", disabled, onselect: () => void move(block, exam, day < today ? today : addDays(day, 1)) },
                { label: "Add to calendar", disabled, onselect: () => void toCalendar(block) },
                { separator: true },
                { label: "Delete", danger: true, disabled, onselect: () => void change("/study/plan", { action: "delete", id: block.id, revision: block.revision }) },
              ]} /></span>
              <span class="day" class:soon={day < today && !block.done}>{dueWords(day, today)}</span>
            </li>
          {/each}
        </ul>
        {#if left >= 0}
          <form onsubmit={(event) => add(event, exam)}>
            <Icon name="plus" size={18} />
            <input bind:value={drafts[exam.id]} aria-label={`Add a step for ${exam.title}`} placeholder="Add a step" maxlength="500" autocomplete="off" />
          </form>
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <EmptyState title="No exams coming up" level={2} />
{/if}

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .exams {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr));
    align-items: start;
    gap: 14px;
    padding: 26px;
  }
  .card {
    min-width: 0;
    padding: 18px 20px 10px;
    border-radius: var(--r-card);
    background: color-mix(in srgb, var(--k) 14%, var(--solid-panel));
  }
  .head {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }
  .title {
    flex: 1;
    min-width: 0;
    padding: 0;
    background: none;
    font: 650 21px / 1.25 var(--font-ui);
    letter-spacing: -0.01em;
    text-align: left;
    overflow-wrap: anywhere;
  }
  p {
    margin: 3px 0 0;
    color: var(--muted);
    font-size: 14px;
  }
  strong {
    display: block;
    margin: 20px 0 8px;
    font: 600 17px / 1.3 var(--font-ui);
  }
  .soon {
    color: var(--warning);
  }
  .steps > li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
  }
  label {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 12px;
    min-width: 0;
    padding: 8px 0;
    font-size: 15px;
    cursor: pointer;
  }
  label span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  input[type="checkbox"] {
    width: 18px;
    min-width: 18px;
    max-width: 18px;
    height: 18px;
    min-height: 18px;
    max-height: 18px;
    border-radius: min(50%, calc(var(--r-panel) * 99));
  }
  .done :is(label, .day) {
    color: var(--subtle);
    text-decoration: line-through;
  }
  .day {
    flex: none;
    color: var(--muted);
    font-size: 13px;
  }
  .day.soon {
    color: var(--warning);
  }
  .more {
    opacity: 0;
  }
  .head:hover .more,
  .steps > li:hover .more,
  .more:focus-within,
  .more:has(:global([aria-expanded="true"])) {
    opacity: 1;
  }
  @media (hover: none) {
    .more {
      opacity: 1;
    }
  }
  form {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--subtle);
  }
  form:focus-within {
    color: var(--ink);
  }
  /* Outranks the shared field: a line of the card, not a box. */
  :global(:root body) form input:not([type="checkbox"]) {
    flex: 1;
    min-width: 0;
    height: 42px;
    padding: 0;
    border: 0;
    background: none;
    font-size: 15px;
    outline: none;
  }
  @media (max-width: 760px) {
    .exams {
      padding: 14px;
    }
  }
</style>
