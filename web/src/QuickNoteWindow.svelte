<script lang="ts">
  import { onMount } from "svelte";
  import ClassPicker from "./lib/ClassPicker.svelte";
  import Icon from "./lib/Icon.svelte";
  import { onBlockChange } from "./lib/live";
  import { QuickDraft } from "./lib/notes/quickDraft.svelte";
  import QuickText from "./lib/notes/QuickText.svelte";
  import { getQuickNote, noteTitle, takeWindowClass, TINTS, type QuickNote } from "./lib/quickNotes";
  import OverflowMenu from "./lib/ui/OverflowMenu.svelte";

  const shown = () => Number(/^#quick-note\/([1-9][0-9]{0,15})$/.exec(window.location.hash)?.[1] ?? 0);
  // Saving a new note names it in the address, so a reload shows it again.
  const saved = (note: QuickNote) => { if (shown() !== note.id) history.replaceState(null, "", `#quick-note/${note.id}`); };
  const wanted = shown();
  /** The one note of this window; a new note has the class the window that opened it gave. */
  let draft = $state.raw<QuickDraft | null>(wanted ? null : new QuickDraft(null, saved, takeWindowClass()));
  let missing = $state(false);

  async function close() { await draft?.flush(); window.close(); }
  async function remove() {
    if (!draft || (draft.body.trim() && !window.confirm(`Delete “${noteTitle(draft.body)}”?`))) return;
    if (await draft.remove()) window.close();
  }
  onMount(() => {
    // Edits from any other window arrive live; the draft keeps what is typed here.
    const stop = onBlockChange((change) => {
      const id = shown();
      if (id && (!change || (change.root?.type === "quick_note" && change.root.number === id)))
        getQuickNote(id).then((found) => { if (found.id === shown()) draft?.receive(found); }).catch(() => { /* Deleted elsewhere: the text stays here. */ });
    });
    if (wanted) getQuickNote(wanted).then((found) => { draft = new QuickDraft(found, saved); })
      .catch(() => { missing = true; history.replaceState(null, "", "#quick-note"); draft = new QuickDraft(null, saved); });
    const leave = () => { if (document.visibilityState === "hidden") void draft?.flush(); };
    const gone = () => void draft?.flush();
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", gone);
    return () => { stop(); document.removeEventListener("visibilitychange", leave); window.removeEventListener("pagehide", gone); draft?.dispose(); };
  });
</script>

<svelte:head><title>{draft?.note ? noteTitle(draft.body) : "Quick note"} · rika!</title></svelte:head>
<main>
  {#if draft}
    {@const now = draft}
    <QuickText draft={now} autofocus onescape={() => void close()} />
    {#if missing}<p role="status">That note was deleted. This is a new one.</p>{/if}
    <footer>
      <ClassPicker value={now.subject} onchange={(subject_id) => void now.set({ subject_id })} variant="chip" />
      <OverflowMenu label="Note actions" items={[
        { label: now.pinned ? "Unpin" : "Pin to top", onselect: () => void now.set({ pinned: !now.pinned }) },
        { separator: true, label: "Colour" },
        ...TINTS.map((tint) => ({ label: tint[0].toUpperCase() + tint.slice(1), checked: now.tint === tint, onselect: () => void now.set({ tint }) })),
        { separator: true },
        { label: "Delete…", danger: true, onselect: () => void remove() },
      ]} />
      <button type="button" class="icon-button" title="Close · Esc" aria-label="Close note window" onclick={() => void close()}><Icon name="close" size={14} /></button>
    </footer>
  {/if}
</main>

<style>
  main { display: flex; flex-direction: column; height: 100dvh; overflow: hidden; background: var(--solid-panel); }
  main > :global(.quick) { flex: 1; border-radius: 0; }
  :global(:root body) main > :global(.quick .text) { min-height: 0; padding: 18px 20px; field-sizing: fixed; font-size: 16.5px; }
  footer { display: flex; align-items: center; gap: 2px; padding: 6px 8px 6px 16px; }
  footer > :global(.class-picker) { margin-right: auto; }
  p { margin: 0; padding: 8px 20px 0; color: var(--muted); }
  /* The desktop app's floating note shows the desktop through it: only its foot stays solid, and the text gets an edge. */
  :global(:root[data-window="transparent"][data-surface="quick-note"]) main { background: color-mix(in srgb, var(--solid-panel) 30%, transparent); }
  :global(:root[data-window="transparent"][data-surface="quick-note"]) footer { background: color-mix(in srgb, var(--solid-panel) 82%, transparent); }
  :global(:root[data-window="transparent"][data-surface="quick-note"]) main > :global(.quick .text) { text-shadow: 0 1px 2px var(--solid-void), 0 0 2px var(--solid-void); }
</style>
