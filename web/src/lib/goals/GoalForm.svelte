<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "../Icon.svelte";
  import DatePicker from "../ui/DatePicker.svelte";
  import { createGoal, loadGoal, updateGoal } from "./api";
  import { emptyMeasure, measureDraft, measureInputs, type Goal, type GoalPart, type MeasureDraft } from "./goals";
  import MeasuresEditor from "./MeasuresEditor.svelte";

  /**
   * A new goal, or an edit of one: title and date, the why and the measures under More. Saving sends the revision
   * it was opened at; if the goal changed meanwhile the server refuses, and the form reloads it, so nothing is overwritten.
   */
  let { goal, part, onsaved, onclose }: {
    /** Null makes a new goal. */
    goal: Goal | null;
    /** Opens More at this part. */
    part?: GoalPart;
    onsaved: (goal: Goal) => void;
    onclose: () => void;
  } = $props();

  let base = $state<Goal | null>(null);
  let title = $state("");
  let why = $state("");
  let target = $state("");
  let measures = $state<MeasureDraft[]>([]);
  let more = $state(untrack(() => part !== undefined));
  let error = $state("");
  let busy = $state(false);
  let dialog: HTMLDialogElement;
  const uid = $props.id();

  function fill(source: Goal | null) {
    base = source;
    title = source?.title ?? "";
    why = source?.why ?? "";
    target = source?.target_date ?? "";
    measures = source?.measures.map(measureDraft) ?? [];
  }
  untrack(() => {
    fill(goal);
    if (part === "measures" || !measures.length) measures = [...measures, emptyMeasure()];
  });
  onMount(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const fields = [...dialog.querySelectorAll<HTMLElement>(part === "measures" ? "[data-measure-name]" : part === "why" ? "textarea" : "[data-title]")];
    fields.at(-1)?.focus();
    return () => previous?.isConnected && previous.focus({ preventScroll: true });
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const name = title.trim();
    if (!name) {
      error = "A goal needs a title.";
      return;
    }
    const checked = measureInputs(measures);
    if (checked.error) {
      error = checked.error;
      more = true;
      return;
    }
    busy = true;
    error = "";
    const fields = { title: name, why: why.trim(), target_date: target || null, measures: checked.measures };
    try {
      onsaved(base ? await updateGoal(base.id, { ...fields, revision: base.revision }) : await createGoal(fields));
    } catch (cause) {
      await refused(cause as Error & { status?: number });
    } finally {
      busy = false;
    }
  }
  async function refused(failure: Error & { status?: number }) {
    error = failure.message;
    if (failure.status !== 409 || !base) return;
    try {
      fill(await loadGoal(base.id));
      more = true;
      error = "This goal changed while you were editing; it has been reloaded. Make your change again.";
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
</script>

<dialog bind:this={dialog} class="workspace-dialog goal-dialog" aria-labelledby={`${uid}-name`} oncancel={(event) => { event.preventDefault(); onclose(); }}>
  <header>
    <h2 id={`${uid}-name`}>{base ? "Edit goal" : "New goal"}</h2>
    <button type="button" class="icon-button" aria-label="Close" title="Close" onclick={onclose}><Icon name="close" size={15} /></button>
  </header>
  <form onsubmit={save}>
    <label>Title<input data-title bind:value={title} required maxlength="200" /></label>
    <div class="field"><label for={`${uid}-date`}>Target date</label><DatePicker id={`${uid}-date`} label="Target date" bind:value={target} /></div>
    <details bind:open={more}>
      <summary>More</summary>
      <div class="more">
        <label>Why<textarea bind:value={why} rows="3" maxlength="2000"></textarea></label>
        <MeasuresEditor bind:measures />
      </div>
    </details>
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    <footer>
      <button type="button" class="button" onclick={onclose}>Cancel</button>
      <button type="submit" class="button primary" disabled={busy}>{base ? "Save" : "Create goal"}</button>
    </footer>
  </form>
</dialog>

<style>
  /* Outranks the shared dialog's own width. */
  :global(:root body) .goal-dialog {
    width: calc(100vw - 24px);
    max-width: 480px;
  }
  .field {
    display: grid;
    gap: 6px;
  }
  .more {
    display: grid;
    gap: 14px;
    padding-top: 8px;
  }
  textarea {
    resize: vertical;
  }
  .error-banner {
    margin: 0;
  }
  /* A long form scrolls under its buttons. The offsets are the shared dialog's padding. */
  footer {
    position: sticky;
    bottom: -22px;
    margin: 0 0 -22px;
    padding-block: 8px 22px;
    background: var(--solid-panel);
  }
</style>
