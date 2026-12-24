<script lang="ts">
  import Icon from "../Icon.svelte";
  import DatePicker from "../ui/DatePicker.svelte";
  import EditDrawer from "../ui/EditDrawer.svelte";
  import Select from "../ui/Select.svelte";
  import type { Collection, Item, Workspace } from "./types";

  /** Edits (or completes a quick-added) class, concept, goal, task or exam. */
  let { kind, item, data, disabled, change, ondelete, onclose }: {
    kind: Collection;
    /** The item to edit, or defaults for a new one (id 0). */
    item: Item;
    data: Workspace;
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    ondelete: (kind: Collection, item: Item) => Promise<boolean>;
    onclose: () => void;
  } = $props();

  const NOUN: Record<Collection, string> = { subjects: "class", projects: "concept", targets: "goal", tasks: "task", exams: "exam" };
  const formId = $props.id();
  // A snapshot of the item: edits stay local until saved.
  // svelte-ignore state_referenced_locally
  let editor = $state<Item>(structuredClone($state.snapshot(item)));
  // svelte-ignore state_referenced_locally
  let hours = $state(Math.round((item.minutes ?? 0) / 0.6) / 100);
  let checklistText = $state("");
  const subject = $derived(data.subjects.find((entry) => entry.id === editor.subject_id));
  /** Select works in strings; the item keeps numeric ids or null. */
  const idText = (id: number | null | undefined) => (id == null ? "" : String(id));
  const idValue = (text: string) => (text ? Number(text) : null);
  const subjects = $derived([{ value: "", label: "No class" }, ...data.subjects.map((entry) => ({ value: String(entry.id), label: entry.name ?? "", color: entry.color }))]);
  const projects = $derived([{ value: "", label: "None" }, ...data.projects.map((entry) => ({ value: String(entry.id), label: entry.name ?? "" }))]);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const identity = editor.id ? { id: editor.id, revision: editor.revision } : {};
    const common = { subject_id: editor.subject_id || null };
    const fields = kind === "subjects" ? { name: editor.name, color: editor.color }
      : kind === "projects" ? { name: editor.name, ...common }
      : kind === "targets" ? { title: editor.title, ...common, project_id: editor.project_id || null, period: editor.period, minutes: Math.round(hours * 60) }
      : kind === "tasks" ? { title: editor.title, ...common, project_id: editor.project_id || null, priority: editor.priority, due_date: editor.due_date || null, done: editor.done || false, checklist: editor.checklist || [] }
      : { title: editor.title, ...common, exam_date: editor.exam_date, timezone: editor.timezone, notes: editor.notes || "" };
    if (await change(`/study/${kind}`, { action: "save", ...identity, ...fields })) onclose();
  }
  function addChecklist() {
    if (!checklistText.trim()) return;
    editor.checklist = [...(editor.checklist || []), { id: crypto.randomUUID(), text: checklistText.trim(), done: false }];
    checklistText = "";
  }
</script>

<EditDrawer title={`${editor.id ? "Edit" : "New"} ${NOUN[kind]}`} meta={kind === "subjects" ? "" : subject?.name ?? ""}
  accent={kind === "subjects" ? editor.color : subject?.color ?? ""} closeLabel={`Close ${NOUN[kind]} editor`} {onclose}>
  <form id={formId} class="fields" onsubmit={save}>
    {#if kind === "subjects" || kind === "projects"}<label class="field">Name<input required maxlength="250" bind:value={editor.name} /></label>
    {:else}<label class="field">Title<input required maxlength="500" bind:value={editor.title} /></label>{/if}
    {#if kind === "subjects"}<label class="field">Colour<input type="color" bind:value={editor.color} /></label>
    {:else}<div class="field"><span>Class</span><Select kind="list" label="Class" options={subjects} value={idText(editor.subject_id)} onchange={(next) => (editor.subject_id = idValue(next))} /></div>{/if}
    {#if (kind === "tasks" || kind === "targets") && data.projects.length}<div class="field"><span>Concept</span><Select kind="list" label="Concept" options={projects} value={idText(editor.project_id)} onchange={(next) => (editor.project_id = idValue(next))} /></div>{/if}
    {#if kind === "targets"}
      <label class="field">{editor.period === "daily" ? "Hours a day" : "Hours a week"}<input type="number" min="0.02" max="168" step="any" required bind:value={hours} /></label>
    {/if}
    {#if kind === "tasks"}
      <div class="field"><span>Priority</span><Select label="Priority" options={[{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }]} bind:value={editor.priority as string} /></div>
      <div class="field"><label for="{formId}-due">Due date</label><DatePicker id="{formId}-due" label="Due date" bind:value={() => editor.due_date ?? "", (next) => (editor.due_date = next)} /></div>
    {/if}
    {#if kind === "exams"}
      <div class="field"><label for="{formId}-exam">Exam date</label><DatePicker id="{formId}-exam" label="Exam date" required bind:value={() => editor.exam_date ?? "", (next) => (editor.exam_date = next)} /></div>
      <div class="field"><span>Time zone</span><Select kind="timezone" label="Time zone" bind:value={editor.timezone as string} /></div>
      <label class="field">Notes<textarea rows="3" bind:value={editor.notes}></textarea></label>
    {/if}
    {#if kind === "tasks"}
      <div class="field">
        <span>Checklist</span>
        {#each editor.checklist || [] as entry (entry.id)}
          <div class="check">
            <label class="check-row"><input type="checkbox" bind:checked={entry.done} />{entry.text}</label>
            <button type="button" class="icon-button" aria-label={`Remove ${entry.text}`} onclick={() => (editor.checklist = editor.checklist?.filter((other) => other.id !== entry.id))}><Icon name="close" size={14} /></button>
          </div>
        {/each}
        <div class="check">
          <input aria-label="New checklist item" placeholder="New item" bind:value={checklistText} maxlength="500"
            onkeydown={(event) => { if (event.key === "Enter") { event.preventDefault(); addChecklist(); } }} />
          <button type="button" class="button" onclick={addChecklist}>Add</button>
        </div>
      </div>
    {/if}
  </form>
  {#snippet footer()}
    {#if editor.id}<button type="button" class="button danger" {disabled} onclick={async () => { if (await ondelete(kind, item)) onclose(); }}>Delete</button>{/if}
    <button type="button" class="button" onclick={onclose}>Cancel</button>
    <button type="submit" class="button primary" form={formId} {disabled}>Save</button>
  {/snippet}
</EditDrawer>

<style>
  .fields {
    display: grid;
    gap: 12px;
  }
  .field {
    display: grid;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .field :is(input:not([type="checkbox"]), textarea) {
    width: 100%;
    box-sizing: border-box;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .check-row {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--ink);
  }
  .danger {
    margin-right: auto;
    color: var(--error);
  }
</style>
