<script lang="ts">
  import { buildStore, setPreferences } from "../build.svelte";
  import OverflowMenu, { type OverflowItem } from "../ui/OverflowMenu.svelte";
  import QuickAdd from "../ui/QuickAdd.svelte";
  import Select from "../ui/Select.svelte";
  import PlanStrip from "./PlanStrip.svelte";
  import PlanTimeline from "./PlanTimeline.svelte";
  import { HEAVY_MINUTES, addDays, blockDay, daysBetween, dayLoad, formatDay, shiftDays, subjectOf, type PlanActions } from "./planning";
  import type { Collection, Guide, Item, Workspace } from "./types";

  /**
   * Exams & plans in one of two layouts, a build preference (ui.study.plans_view): Timeline
   * (countdown tiles over a two-week Gantt) or Agenda (a list per day beside a countdown rail).
   * Both share Add exam, the ⋯ menu (Make a plan, past exams) and the plan's actions.
   */
  let { data, disabled, change, confirm, notify, fail, onedit, onstudy, onopen }: {
    data: Workspace;
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    confirm: (message: string) => boolean;
    notify: (message: string) => void;
    fail: (message: string) => void;
    onedit: (kind: Collection, item?: Item, defaults?: Partial<Item>) => void;
    onstudy: (exam: Item) => void;
    onopen: (guide: Guide) => void;
  } = $props();

  const id = $props.id();
  const today = $derived(data.stats.today);
  const upcoming = $derived(data.exams.filter((exam) => exam.exam_date! >= today).sort((a, b) => a.exam_date!.localeCompare(b.exam_date!)));
  const past = $derived(data.exams.filter((exam) => exam.exam_date! < today).sort((a, b) => b.exam_date!.localeCompare(a.exam_date!)));
  const returns = $derived(data.guides.filter((guide) => guide.state.next_review));

  const view = $derived(buildStore.build.ui.study.plans_view);
  const LAYOUTS = [{ value: "timeline", label: "Timeline" }, { value: "days", label: "Agenda" }];
  function setView(next: string) {
    if (next === "timeline" || next === "days") void setPreferences({ ui: { study: { plans_view: next } } });
  }

  let examTitle = $state("");
  let examDate = $state("");
  let examSubject = $state("");
  $effect.pre(() => { if (!examDate) examDate = addDays(today, 7); });
  const subjectOptions = $derived([{ value: "", label: "No subject" }, ...data.subjects.map((item) => ({ value: String(item.id), label: item.name ?? "", color: item.color }))]);
  /** A subject typed into the exam's subject chip is created on the spot. */
  async function createSubject(name: string) {
    if (await change("/study/subjects", { action: "save", name, color: "#7c6fdb" }))
      examSubject = String(data.subjects.filter((item) => item.name === name).at(-1)?.id ?? "");
  }
  async function addExam(title: string) {
    if (!examDate) return false;
    const saved = await change("/study/exams", {
      action: "save", title, subject_id: examSubject ? Number(examSubject) : null, exam_date: examDate, timezone: data.settings.timezone, notes: "",
    });
    if (saved) { examDate = addDays(today, 7); examSubject = ""; }
    return saved;
  }

  let planDialog = $state<HTMLDialogElement>();
  let planExam = $state("");
  let planStart = $state("");
  let planMinutes = $state(180);
  let planBlock = $state(60);
  let planTime = $state("17:00");
  let replacePlan = $state(false);
  function openPlan() {
    if (!upcoming.some((exam) => String(exam.id) === planExam)) planExam = upcoming[0] ? String(upcoming[0].id) : "";
    if (!planStart || planStart < today) planStart = today;
    planDialog?.showModal();
  }
  async function generatePlan(event: SubmitEvent) {
    event.preventDefault();
    const exam = data.exams.find((item) => item.id === Number(planExam));
    if (!exam) return fail("Choose an exam.");
    if (await change("/study/generate-plan", {
      exam_id: exam.id, exam_revision: exam.revision, start_date: planStart, minutes: Number(planMinutes),
      block_minutes: Number(planBlock), local_time: planTime, replace: replacePlan,
    })) planDialog?.close();
  }
  const menu = $derived<OverflowItem[]>([
    { label: "Make a plan", disabled: !upcoming.length, onselect: openPlan },
    ...(past.length ? [{ separator: true } as const, ...past.map((exam) => ({ label: `Past exam: ${exam.title}`, onselect: () => onedit("exams", exam) }))] : []),
  ]);

  /** Moves a block to another day at the same local time, keeping it before its exam. */
  async function move(block: Item, date: string) {
    const exam = data.exams.find((item) => item.id === block.exam_id);
    if (date < today) return fail("Study blocks can only move to today or later.");
    if (exam && date >= exam.exam_date!) return fail(`Blocks for ${exam.title} stay before the exam on ${formatDay(exam.exam_date!, { day: "numeric", month: "short" })}.`);
    const days = daysBetween(blockDay(block), date);
    const timezone = block.timezone || "UTC";
    if (!await change("/study/plan", { id: block.id, revision: block.revision, start: shiftDays(block.start!, timezone, days), end: shiftDays(block.end!, timezone, days) })) return;
    const load = dayLoad(data.plans, date);
    if (load > HEAVY_MINUTES) notify(`${formatDay(date, { weekday: "long", day: "numeric", month: "short" })} now has ${load} min planned — a heavy day.`);
  }
  async function exportBlock(block: Item) {
    if (!confirm("Add this study block to your local calendar? Google sync remains a separate calendar choice.")) return;
    await change("/calendar/events", {
      title: block.title, start: block.start, end: block.end, timezone: block.timezone, all_day: false,
      source_key: `study-plan:${block.id}`,
      description: `Study block for ${subjectOf(data, block.subject_id)?.name || "Unassigned"}. Created from your saved study plan.`,
    });
  }
  const actions: PlanActions = {
    get disabled() { return disabled; },
    onedit: (exam) => onedit("exams", exam),
    // A block of no exam still names its subject, which is all a session needs.
    onstart: (block) => onstudy(data.exams.find((exam) => exam.id === block.exam_id) ?? block),
    ontoggle: (block) => void change("/study/plan", { id: block.id, revision: block.revision, done: !block.done }),
    onmove: (block, date) => void move(block, date),
    onexport: (block) => void exportBlock(block),
    ondelete: (block) => void change("/study/plan", { action: "delete", id: block.id, revision: block.revision }),
    ongrade: (guide, result) => void change("/study/returns", { session_id: guide.id, revision: guide.revision, result }),
    onopen: (guide) => onopen(guide),
  };
</script>

{#snippet layout()}
  <Select label="Plan layout" kind="segments" value={view} options={LAYOUTS} onchange={setView} />
{/snippet}
{#snippet create()}
  <QuickAdd label="Add exam" placeholder="Organic chemistry midterm" bind:value={examTitle} onsave={addExam}
    onmore={(title) => onedit("exams", undefined, { title, exam_date: examDate, subject_id: examSubject ? Number(examSubject) : null })}>
    {#snippet chips()}
      <input class="date-chip" type="date" aria-label="Exam date" required bind:value={examDate} />
      <Select kind="search" label="Exam subject" options={subjectOptions} bind:value={examSubject} oncreate={createSubject} createLabel={(name) => `New subject “${name}”`} />
    {/snippet}
  </QuickAdd>
  <OverflowMenu label="Plan actions" items={menu} />
{/snippet}

<div class="plans">
  {#if view === "days"}
    <PlanStrip {data} exams={upcoming} {returns} {actions} {layout} {create} />
  {:else}
    <PlanTimeline {data} exams={upcoming} {returns} {actions}>
      {#snippet tools()}{@render layout()}{@render create()}{/snippet}
    </PlanTimeline>
  {/if}
</div>

<dialog bind:this={planDialog} class="plan-dialog" aria-labelledby={`${id}-plan`}>
  <form onsubmit={generatePlan}>
    <h2 id={`${id}-plan`}>Make a plan</h2>
    <div class="field"><span>Exam</span><Select kind="list" label="Exam" placeholder="Choose exam" options={upcoming.map((exam) => ({ value: String(exam.id), label: exam.title ?? "", hint: exam.exam_date }))} bind:value={planExam} /></div>
    <label class="field">First day<input type="date" required bind:value={planStart} /></label>
    <div class="pair">
      <label class="field">Total minutes<input type="number" min="1" max="10080" required bind:value={planMinutes} /></label>
      <label class="field">Per block<input type="number" min="1" max="240" required bind:value={planBlock} /></label>
    </div>
    <label class="field">Start time<input type="time" required bind:value={planTime} /></label>
    <label class="check-row"><input type="checkbox" bind:checked={replacePlan} />Replace this exam's existing plan</label>
    <div class="buttons">
      <button type="button" class="pill" onclick={() => planDialog?.close()}>Cancel</button>
      <button type="submit" class="pill primary" {disabled}>Save plan</button>
    </div>
  </form>
</dialog>

<style>
  .plans {
    container-type: inline-size;
    min-width: 0;
  }
  .date-chip {
    height: 24px;
    padding: 0 10px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
    background: transparent;
    color: var(--ink);
    font: 500 var(--fs-label) var(--font-ui);
  }
  .plan-dialog {
    width: min(320px, calc(100vw - 32px));
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--r-menu);
    background: var(--surface-raised);
    color: var(--ink);
  }
  .plan-dialog::backdrop {
    background: color-mix(in srgb, var(--surface) 55%, transparent);
  }
  form {
    display: grid;
    gap: 12px;
    padding: 16px;
  }
  h2 {
    margin: 0;
    font: 600 var(--fs-heading) var(--font-ui);
  }
  .field {
    display: grid;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .field input {
    width: 100%;
    box-sizing: border-box;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .check-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--fs-control);
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
