<script lang="ts">
  import DatePicker from "../ui/DatePicker.svelte";
  import EditDrawer from "../ui/EditDrawer.svelte";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import Select from "../ui/Select.svelte";
  import { RECALL_TEMPLATE, REFLECTION_TEMPLATE } from "./HelpersView.svelte";
  import { formatDay, localDay, localTime, zonedInstant } from "./planning";
  import type { Session, Workspace } from "./types";

  /**
   * Log or correct a completed study record: docked beside the Tools history list, or in the
   * edit drawer (Progress). The start is a date and a wall-clock time in the record's timezone.
   */
  let { session, data, subjectId, projectId, disabled, change, onclose, ondelete, docked = false }: {
    session: Session | null;
    data: Workspace;
    /** Defaults for a new record: the session focus picked in the cockpit. */
    subjectId: string;
    projectId: string;
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    /** Cancel, close, or a save; a save passes the record's start (ISO). */
    onclose: (saved?: string) => void;
    /** Offers Delete record in the ⋯ menu (docked only). */
    ondelete?: (session: Session) => void;
    docked?: boolean;
  } = $props();

  // Edits stay local until saved: the form starts from a snapshot of the props.
  // svelte-ignore state_referenced_locally
  const initial = session, defaults = { zone: data.settings.timezone, subjectId, projectId };
  const startedAt = initial?.started_at || new Date(Date.now() - 25 * 60000).toISOString();
  let zone = $state(initial?.timezone || defaults.zone || "UTC");
  let day = $state(localDay(startedAt, initial?.timezone || defaults.zone || "UTC"));
  let time = $state(localTime(startedAt, initial?.timezone || defaults.zone || "UTC"));
  let minutes = $state(initial ? Math.round((initial.duration_seconds / 60) * 100) / 100 : 25);
  let subject = $state(initial ? initial.subject_id?.toString() || "" : defaults.subjectId);
  let project = $state(initial ? initial.project_id?.toString() || "" : defaults.projectId);
  let notes = $state(initial?.notes || "");
  let distractions = $state(initial?.distractions || "");
  const formId = $props.id();
  const title = initial ? "Edit record" : "Log study";
  const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

  const subjects = $derived([{ value: "", label: "Unassigned" }, ...data.subjects.map((item) => ({ value: String(item.id), label: item.name ?? "", color: item.color }))]);
  const concepts = $derived([{ value: "", label: "None" }, ...data.projects.map((item) => ({ value: String(item.id), label: item.name ?? "" }))]);
  /** The wall-clock end, "14:10"; empty while the start or length is not valid. */
  const ends = $derived.by(() => {
    if (!TIME.test(time) || !(minutes > 0)) return "";
    const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + Math.round(minutes);
    return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  });

  function addTemplate(template: string) {
    notes = notes.trim() ? `${notes.trimEnd()}\n\n${template}` : template;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const started = zonedInstant(day, time, zone);
    if (await change("/study/sessions", {
      action: "save",
      request_id: crypto.randomUUID(),
      ...(initial ? { id: initial.id, revision: initial.revision } : {}),
      started_at: started,
      timezone: zone,
      duration_seconds: Math.round(minutes * 60),
      subject_id: subject ? Number(subject) : null,
      project_id: project ? Number(project) : null,
      notes,
      distractions,
    })) onclose(started);
  }

  /** Ctrl+Enter saves from the notes; Enter in a single-line field already does. */
  function keydown(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }
</script>

{#snippet form()}
  <form id={formId} class="form" onsubmit={save}>
    <div class="f"><span class="label">Subject</span><Select kind="list" label="Subject" options={subjects} bind:value={subject} /></div>
    <div class="f"><span class="label">Concept</span><Select kind="list" label="Concept" options={concepts} bind:value={project} /></div>
    <div class="trio">
      <div class="f"><span class="label">Date</span><DatePicker id="{formId}-date" label="Date" required display={formatDay(day, { month: "short", day: "numeric" })} action="today" bind:value={day} /></div>
      <label class="f"><span class="label">Start</span>
        <input class="num" required bind:value={time} inputmode="numeric" autocomplete="off" placeholder="HH:MM" maxlength="5" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" title="A time like 09:30" />
      </label>
      <label class="f"><span class="label">Minutes</span>
        <input class="num" type="number" min="1" max="10080" step="any" required bind:value={minutes} />
      </label>
    </div>
    {#if ends}<span class="ends">Ends {ends}{#if initial}, {initial.source === "focus" ? "timer" : "manual"}{/if}</span>{/if}
    <div class="f"><span class="label">Timezone</span><Select kind="timezone" label="Timezone" bind:value={zone} /></div>
    <label class="f"><span class="label">Notes</span><textarea rows="4" bind:value={notes} onkeydown={keydown} aria-keyshortcuts="Control+Enter"></textarea></label>
    <label class="f"><span class="label">Distractions</span><input bind:value={distractions} autocomplete="off" /></label>
    <hr class="rule" />
    <div class="helpers">
      <button type="button" class="pill" title="Add the recall template to the notes" onclick={() => addTemplate(RECALL_TEMPLATE)}>Recall note</button>
      <button type="button" class="pill" title="Add the reflection template to the notes" onclick={() => addTemplate(REFLECTION_TEMPLATE)}>Reflect</button>
    </div>
  </form>
{/snippet}

{#snippet actions()}
  <button type="button" class="pill ghost" onclick={() => onclose()}>Cancel</button>
  <button type="submit" class="pill primary" form={formId} {disabled} aria-keyshortcuts="Enter">Save changes<kbd aria-hidden="true">↵</kbd></button>
{/snippet}

{#if docked}
  <aside class="docked" aria-labelledby="{formId}-title">
    <header class="head">
      <h3 id="{formId}-title">{title}</h3>
      {#if initial && ondelete}<OverflowMenu items={[{ label: "Delete record", danger: true, onselect: () => ondelete(initial) }]} />{/if}
    </header>
    {@render form()}
    <footer class="foot">{@render actions()}</footer>
  </aside>
{:else}
  <EditDrawer {title} closeLabel="Close session editor" onclose={() => onclose()}
    accent={data.subjects.find((item) => String(item.id) === subject)?.color ?? ""}>
    {@render form()}
    {#snippet footer()}{@render actions()}{/snippet}
  </EditDrawer>
{/if}

<style>
  .docked {
    display: grid;
    grid-template-rows: auto 1fr auto;
    align-content: start;
    min-width: 0;
  }
  .head,
  .foot {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: var(--control-h);
    padding: 10px 12px 10px 16px;
  }
  .head {
    justify-content: space-between;
    border-bottom: 1px solid var(--hairline);
  }
  .docked .head h3 {
    margin: 0;
    font: 600 var(--fs-subheading) / 1.3 var(--font-ui);
  }
  .foot {
    justify-content: flex-end;
    border-top: 1px solid var(--hairline);
  }
  .form {
    display: grid;
    align-content: start;
    gap: 12px;
  }
  .docked .form {
    padding: 14px 16px;
  }
  .f {
    display: grid;
    gap: 5px;
    min-width: 0;
  }
  .label {
    color: var(--muted);
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  .f :is(input, textarea) {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }
  textarea {
    resize: vertical;
    line-height: 1.45;
  }
  .num {
    font-family: var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  input[type="number"] {
    appearance: textfield;
    -moz-appearance: textfield;
  }
  input[type="number"]::-webkit-inner-spin-button,
  input[type="number"]::-webkit-outer-spin-button {
    appearance: none;
    margin: 0;
  }
  .trio {
    display: grid;
    grid-template-columns: 1.2fr 1fr 1fr;
    gap: 8px;
  }
  .ends {
    margin-top: -6px;
    color: var(--muted);
    font: 400 var(--fs-label) / 1.3 var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  .rule {
    width: 100%;
    height: 1px;
    margin: 0;
    border: 0;
    background: var(--hairline);
  }
  .helpers {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ghost {
    border-color: transparent;
    background: transparent;
  }
  kbd {
    margin-left: 2px;
    padding: 1px 4px;
    border-color: color-mix(in srgb, currentColor 35%, transparent);
    background: transparent;
    color: inherit;
    line-height: 1;
  }
</style>
