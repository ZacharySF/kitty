<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import QuickText from "../../notes/QuickText.svelte";
  import { QuickDraft } from "../../notes/quickDraft.svelte";
  import { getQuickNote, type Tint } from "../../quickNotes";
  import { linkOf } from "../pieces";
  import Shortcut from "./Shortcut.svelte";

  /**
   * A note written on the board. It is a quick note, so it stands in Notes too. Without an `id` it is new: it gets one
   * with the first thing on it, and goes again when it is left empty. One that is a web address is a link until it is
   * written in.
   */
  let { id, tint, writing, revision, onkept, onwriting, onempty }: {
    id: number | null;
    tint: Tint;
    /** Whether its words are being written. */
    writing: boolean;
    revision: number;
    onkept: (id: number) => void;
    onwriting: (writing: boolean) => void;
    onempty: () => void;
  } = $props();
  let draft = $state.raw<QuickDraft | null>(null);
  let lost = $state("");
  const link = $derived(!writing && draft ? linkOf(draft.body) : null);
  if (untrack(() => id) === null) {
    const fresh = new QuickDraft(null, (note) => { if (id === null) onkept(note.id); });
    void fresh.set({ tint: untrack(() => tint) });
    draft = fresh;
  }
  $effect(() => {
    void revision;
    if (id === null) return;
    getQuickNote(id).then((note) => {
      if (draft) draft.receive(note);
      else draft = new QuickDraft(note, () => {});
      lost = "";
    }, (cause: Error & { status?: number }) => { lost = cause.status === 404 ? "This note was deleted." : cause.message; });
  });
  onDestroy(() => draft?.dispose());
</script>

{#if lost && !draft}<p class="pane muted">{lost}</p>
{:else if link}<Shortcut icon="link" {...link} />
{:else if draft}
  <div class="sticky" onfocusin={() => onwriting(true)} onfocusout={() => { onwriting(false); if (id === null && draft?.blank !== false) onempty(); }}><QuickText {draft} small autofocus={id === null} /></div>
{/if}

<style>
  .sticky {
    height: 100%;
    border-radius: var(--r-panel);
    background: var(--solid-panel);
  }
  .sticky > :global(.quick) {
    height: 100%;
  }
  p {
    height: 100%;
    margin: 0;
    padding: 14px 16px;
  }
</style>
