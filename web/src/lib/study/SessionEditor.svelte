<script lang="ts">
  import DatePicker from "../ui/DatePicker.svelte";
  import EditDrawer from "../ui/EditDrawer.svelte";
  import Select from "../ui/Select.svelte";
  import { deviceZone } from "../studyTimer.svelte";
  import { formatDay, localDay, localTime, zonedInstant } from "./planning";
  import type { Session, Workspace } from "./types";

  /** Logs a finished stretch of study, or corrects one. Its start is a date and a wall-clock time in the time zone it happened in. */
  let { session, data, subjectId, disabled, change, onclose, ondelete }: {
    session: Session | null;
    data: Workspace;
    /** The class a new session starts with. */
    subjectId: string;
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    onclose: () => void;
    ondelete: (session: Session) => Promise<boolean>;
  } = $props();

  // Edits stay local until saved: the form starts from a snapshot of the props.
  // svelte-ignore state_referenced_locally
  const initial = session, defaults = { zone: deviceZone, subjectId };
  const opened = Date.now();
  const startedAt = initial?.started_at || new Date(opened - 25 * 60_000).toISOString();
  let zone = $state(initial?.timezone || defaults.zone);
  let day = $state(localDay(startedAt, initial?.timezone || defaults.zone));
  let time = $state(localTime(startedAt, initial?.timezone || defaults.zone));
  let minutes = $state(initial ? Math.round((initial.duration_seconds / 60) * 100) / 100 : 25);
  let subject = $state(initial ? initial.subject_id?.toString() || "" : defaults.subjectId);
  let project = $state(initial ? initial.project_id?.toString() || "" : "");
  let notes = $state(initial?.notes || "");
  let distractions = $state(initial?.distractions || "");
  const formId = $props.id();

  const subjects = $derived([{ value: "", label: "No class" }, ...data.subjects.map((item) => ({ value: String(item.id), label: item.name ?? "", color: item.color }))]);
  const concepts = $derived([{ value: "", label: "None" }, ...data.projects.map((item) => ({ value: String(item.id), label: item.name ?? "" }))]);

  /** A new session ends as it is logged, so a longer one began earlier, until its start is written by hand. */
  let placed = !!initial;
  function lengthened() {
    if (placed || !(minutes > 0)) return;
    const start = new Date(opened - minutes * 60_000).toISOString();
    day = localDay(start, zone);
    time = localTime(start, zone);
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (await change("/study/sessions", {
      action: "save",
      request_id: crypto.randomUUID(),
      ...(initial ? { id: initial.id, revision: initial.revision } : {}),
      started_at: zonedInstant(day, time, zone),
      timezone: zone,
      duration_seconds: Math.round(minutes * 60),
      subject_id: subject ? Number(subject) : null,
      project_id: project ? Number(project) : null,
      notes,
      distractions,
    })) onclose();
  }

  /** Ctrl+Enter saves from the notes; Enter in a single-line field already does. */
  function keydown(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }
</script>

<EditDrawer title={initial ? "Edit session" : "Log study"} closeLabel="Close session editor" {onclose}
  accent={data.subjects.find((item) => String(item.id) === subject)?.color ?? ""}>
  <form id={formId} class="form" onsubmit={save}>
    <div class="field"><span>Class</span><Select kind="list" label="Class" options={subjects} bind:value={subject} /></div>
    {#if data.projects.length}<div class="field"><span>Concept</span><Select kind="list" label="Concept" options={concepts} bind:value={project} /></div>{/if}
    <div class="trio">
      <div class="field"><span>Date</span><DatePicker id="{formId}-date" label="Date" required display={formatDay(day, { month: "short", day: "numeric" })} action="today" bind:value={day} onpick={() => (placed = true)} /></div>
      <label class="field"><span>Start</span>
        <input required bind:value={time} oninput={() => (placed = true)} inputmode="numeric" autocomplete="off" placeholder="HH:MM" maxlength="5" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" title="A time like 09:30" />
      </label>
      <label class="field"><span>Minutes</span><input type="number" min="1" max="10080" step="any" required bind:value={minutes} oninput={lengthened} /></label>
    </div>
    <div class="field"><span>Time zone</span><Select kind="timezone" label="Time zone" bind:value={zone} /></div>
    <label class="field"><span>Notes</span><textarea rows="5" bind:value={notes} onkeydown={keydown} aria-keyshortcuts="Control+Enter"></textarea></label>
    <label class="field"><span>Distractions</span><input bind:value={distractions} autocomplete="off" /></label>
  </form>
  {#snippet footer()}
    {#if initial}<button type="button" class="button danger" {disabled} onclick={async () => { if (await ondelete(initial)) onclose(); }}>Delete</button>{/if}
    <button type="button" class="button" onclick={onclose}>Cancel</button>
    <button type="submit" class="button primary" form={formId} {disabled}>Save</button>
  {/snippet}
</EditDrawer>

<style>
  .form {
    display: grid;
    align-content: start;
    gap: 14px;
  }
  .field {
    display: grid;
    gap: 5px;
    min-width: 0;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .field :is(input, textarea) {
    width: 100%;
    min-width: 0;
  }
  textarea {
    resize: vertical;
  }
  input[type="number"] {
    appearance: textfield;
  }
  .trio {
    display: grid;
    grid-template-columns: 1.2fr 1fr 1fr;
    gap: 8px;
  }
  .danger {
    margin-right: auto;
    color: var(--error);
  }
</style>
