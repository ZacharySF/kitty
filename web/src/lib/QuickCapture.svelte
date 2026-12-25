<script lang="ts">
  import { tick } from "svelte";
  import ClassPicker from "./ClassPicker.svelte";
  import Icon from "./Icon.svelte";
  import { createQuickNote, popOutQuickNote } from "./quickNotes";

  /** Ctrl + Shift + N: one field, a class and Save (Ctrl + Enter). Float moves the note to its own window. */
  let { onsaved }: { onsaved?: () => void } = $props();
  let dialog = $state<HTMLDialogElement>();
  let field = $state<HTMLTextAreaElement>();
  let body = $state("");
  let subject = $state<number | null>(null);
  let error = $state("");
  let busy = $state(false);
  let opener: HTMLElement | null = null;

  export async function open(subjectId: number | null) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    body = "";
    subject = subjectId;
    error = "";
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
  function keydown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save(); }
  }
</script>

<dialog bind:this={dialog} class="quick-capture" aria-label="Quick note" onclose={closed}>
  <form method="dialog" onsubmit={event => { event.preventDefault(); void save(); }}>
    <textarea class="text" bind:this={field} bind:value={body} rows="5" placeholder="Write it down…" aria-label="Quick note text" onkeydown={keydown}></textarea>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="foot">
      <ClassPicker value={subject} onchange={next => { subject = next; }} variant="chip" />
      <span class="gap"></span>
      <button type="button" class="icon-button" aria-label="Float in own window" title="Float in own window" onclick={openWindow} disabled={busy}><Icon name="float" size={15} /></button>
      <button type="button" class="icon-button" aria-label="Close" title="Close · Esc" onclick={close}><Icon name="close" size={15} /></button>
      <button type="submit" class="button primary" disabled={busy} title="Save · Ctrl Enter">Save</button>
    </div>
  </form>
</dialog>

<style>
  :global(:root body) .quick-capture { width: min(440px, calc(100vw - 32px)); padding: 0; }
  :global(:root body) .quick-capture .text {
    display: block;
    width: 100%;
    min-height: 120px;
    padding: 16px;
    border: 0;
    border-radius: 0;
    background: none;
    resize: none;
    field-sizing: content;
    max-height: 50dvh;
    font: 400 var(--fs-heading) / 1.55 var(--font-ui);
  }
  .quick-capture textarea:focus-visible { outline: none; box-shadow: none; }
  .error { margin: 0; padding: 0 16px 10px; color: var(--error); font-size: var(--fs-label); }
  .foot { display: flex; align-items: center; gap: 6px; padding: 10px 10px 10px 16px; border-top: 1px solid var(--hairline); }
  .gap { flex: 1; }
</style>
