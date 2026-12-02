<script lang="ts">
  import { tick } from "svelte";
  import ClassPicker from "./ClassPicker.svelte";
  import { createQuickNote, popOutQuickNote, quickNotesOwnWindow, setQuickNotesOwnWindow } from "./quickNotes";

  /** Ctrl + Shift + N: a small capture dialog. Ctrl + Enter saves; "Open in its own window" moves the
   *  note to a floating window; the checkbox makes that window the default for the chord. */
  let { onsaved }: { onsaved?: () => void } = $props();
  let dialog = $state<HTMLDialogElement>();
  let field = $state<HTMLTextAreaElement>();
  let body = $state("");
  let subject = $state<number | null>(null);
  let ownWindow = $state(quickNotesOwnWindow());
  let error = $state("");
  let busy = $state(false);
  let opener: HTMLElement | null = null;

  export async function open(subjectId: number | null) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    body = "";
    subject = subjectId;
    error = "";
    ownWindow = quickNotesOwnWindow();
    dialog?.showModal();
    await tick();
    field?.focus();
  }
  function close() {
    dialog?.close();
  }
  function closed() {
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }
  async function save() {
    if (busy) return;
    if (!body.trim()) { close(); return; }
    busy = true;
    try {
      await createQuickNote(body, "rose", subject);
      onsaved?.();
      close();
    } catch (cause) { error = `${(cause as Error).message} Try saving again.`; }
    finally { busy = false; }
  }
  /** The typed text (if any) is saved first, so the window opens on it. */
  async function openWindow() {
    if (busy) return;
    busy = true;
    try {
      if (body.trim()) popOutQuickNote((await createQuickNote(body, "rose", subject)).id);
      else popOutQuickNote(undefined, subject);
      close();
    } catch (cause) { error = `${(cause as Error).message} Try again.`; }
    finally { busy = false; }
  }
  function remember(on: boolean) {
    ownWindow = on;
    setQuickNotesOwnWindow(on);
  }
  function keydown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save(); }
  }
</script>

<dialog bind:this={dialog} class="quick-capture" aria-labelledby="quick-capture-title" onclose={closed}>
  <form method="dialog" onsubmit={event => { event.preventDefault(); void save(); }}>
    <h2 id="quick-capture-title">Quick note</h2>
    <textarea bind:this={field} bind:value={body} rows="4" placeholder="Jot something…" aria-label="Quick note text" onkeydown={keydown}></textarea>
    <ClassPicker value={subject} onchange={next => { subject = next; }} />
    <label class="remember">
      <input type="checkbox" checked={ownWindow} onchange={event => remember(event.currentTarget.checked)} />
      Quick notes open in their own window
    </label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" onclick={openWindow} disabled={busy}>Open in its own window</button>
      <button type="button" onclick={close}>Cancel</button>
      <button type="submit" class="primary" disabled={busy} title="Ctrl + Enter">Save note</button>
    </div>
  </form>
</dialog>

<style>
  .quick-capture {
    width: min(420px, calc(100vw - 32px));
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: var(--r-menu);
    background: var(--surface-raised);
    color: var(--ink);
  }
  .quick-capture::backdrop { background: color-mix(in srgb, var(--surface) 55%, transparent); }
  form { display: grid; gap: 10px; }
  h2 { margin: 0; font: 600 var(--fs-control) var(--font-ui); }
  textarea {
    width: 100%;
    min-height: 96px;
    resize: vertical;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: var(--r-field);
    background: var(--surface);
    color: var(--ink);
    font: var(--fs-control)/1.5 var(--font-ui);
  }
  .remember { display: flex; gap: 8px; align-items: center; font: var(--fs-label) var(--font-ui); color: var(--muted); }
  .error { margin: 0; color: var(--error); font: var(--fs-label) var(--font-ui); }
  .actions { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
  .actions button { min-height: var(--control-h); }
</style>
