<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { api } from "../api";
  import { firstBlock, insertSpecs } from "../blockEdits";
  import { PageDoc, type PageState } from "../blockDoc";
  import { parseMarkdown } from "../blockText";
  import ClassPicker from "../ClassPicker.svelte";
  import EmptyState from "../EmptyState.svelte";
  import { onBlockChange, transact } from "../live";
  import { createNotePage } from "../noteClasses";
  import { getQuickNote, listQuickNotes, noteTitle, popOutQuickNote, TINTS, type QuickNote } from "../quickNotes";
  import { useFocus } from "../rika/focus.svelte";
  import { usePageMenu, useWorkspaceContext } from "../workspaceContext.svelte";
  import { editedAt, type KindProps } from "./place";
  import { QuickDraft } from "./quickDraft.svelte";
  import QuickText from "./QuickText.svelte";

  let { open, fresh = false, onopened, onchanged, onpage }: KindProps & {
    /** The note became this page. */
    onpage: (page: number) => void;
  } = $props();
  const pane = useWorkspaceContext();
  let draft = $state.raw<QuickDraft | null>(null);
  let blank = $state(false), error = $state("");
  const shown = $derived(draft?.note?.id ?? null);

  /** What the list beside it was last told, or asked for. */
  let told: number | null | undefined;
  function tell(note: QuickNote | null) {
    const id = note?.id ?? null;
    if (id === told) return;
    told = id;
    onopened(id, note ? noteTitle(note) : "");
  }
  function saved(note: QuickNote) {
    tell(note);
    onchanged();
  }
  function show(note: QuickNote | null) {
    draft?.dispose();
    draft = new QuickDraft(note, saved);
    blank = false;
  }
  async function load(id: number | null) {
    error = "";
    try {
      const note = id === null ? (await listQuickNotes())[0] : await getQuickNote(id);
      if (told !== id) return;
      if (note) { show(note); tell(note); }
      else { draft = null; blank = true; }
    } catch (cause) {
      if (told !== id) return;
      error = (cause as Error).message;
      draft = null;
      tell(null);
    }
  }
  $effect(() => {
    const id = open;
    if (id === told) return;
    untrack(() => { told = id; if (fresh && id === null) show(null); else void load(id); });
  });

  /** An empty note; it is stored, and listed, with the first thing on it. */
  export async function create() { show(null); tell(null); }
  export async function flush() { return (await draft?.flush()) ?? true; }
  export const discard = () => draft?.discard();
  export const hasUnsavedChanges = () => draft?.unsaved ?? false;

  /** Its first line becomes the page's title, the rest its text; the note itself goes to Trash. */
  async function turnIntoPage() {
    const from = draft;
    if (!from?.note || !(await from.flush())) return;
    try {
      const [first, ...rest] = from.body.trim().split("\n");
      const page = await createNotePage(from.subject);
      const state = await api<PageState>(`/blocks/page?type=page&number=${page}`);
      const doc = PageDoc.from(state), id = () => crypto.randomUUID();
      const start = firstBlock(doc, id), specs = parseMarkdown(rest.join("\n").trim());
      for (const op of start.ops) doc.apply(op);
      const text = specs.length ? insertSpecs(doc, start.focus!.id, 0, 0, specs, id).ops : [];
      const reply = await transact({ txn_id: id(), base: {}, ops: [{ op: "text", id: state.page_id, text: first.trim().slice(0, 200) || "Untitled" }, ...(specs.length || from.ink.length ? [...start.ops, ...text] : []),
        ...(from.ink.length ? [{ op: "set" as const, id: start.focus!.id, props: { ink: from.ink } }] : [])] });
      if (reply.type !== "ack") throw new Error(reply.error);
      await from.remove();
      onpage(page);
    } catch (cause) { error = (cause as Error).message; }
  }
  usePageMenu(() => {
    const now = draft;
    if (!now) return [];
    return [
      { label: "Float in own window", disabled: !now.note, onselect: () => void now.flush().then(() => now.note && popOutQuickNote(now.note.id)) },
      { label: "Turn into a page", disabled: !now.note, onselect: () => void turnIntoPage() },
      { separator: true, label: "Colour" },
      ...TINTS.map((tint) => ({ label: tint[0].toUpperCase() + tint.slice(1), checked: now.tint === tint, onselect: () => void now.set({ tint }) })),
    ];
  });
  $effect(() => {
    const status = draft?.status;
    pane.setStatus(status === "conflict" || status === "error" ? { state: "failed", detail: draft?.message } : status && status !== "saved" ? { state: "unsaved" } : { state: "saved" });
    return () => pane.setStatus(null);
  });
  useFocus(() => draft?.note ? { kind: "quick_note", id: draft.note.id, title: noteTitle(draft), detail: draft.pinned ? "pinned" : undefined } : null);
  onMount(() => {
    // The same note in its own window, or on another device.
    const stop = onBlockChange((change) => {
      const id = shown;
      if (id && (!change || (change.root?.type === "quick_note" && change.root.number === id)))
        getQuickNote(id).then((note) => { if (note.id === shown) draft?.receive(note); }).catch(() => { /* It was deleted: the list says so. */ });
    });
    const flush = () => void draft?.flush();
    const hidden = () => { if (document.hidden) flush(); };
    const leave = (event: BeforeUnloadEvent) => { if (draft?.unsaved) { flush(); event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      stop();
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", leave);
      document.removeEventListener("visibilitychange", hidden);
      draft?.dispose();
    };
  });
</script>

<div class="quick-page" data-sheet>
  <div class="sheet">
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    {#if draft}
      <time class="edited">{draft.note ? editedAt(draft.note.updated_at) : "New quick note"}</time>
      {#key draft}<QuickText {draft} autofocus={!draft.note} />{/key}
      <ClassPicker value={draft.subject} onchange={(subject_id) => void draft?.set({ subject_id })} variant="chip" />
    {:else if blank}<EmptyState title="No quick notes yet" />{/if}
  </div>
</div>

<style>
  .quick-page { height: 100%; min-height: 0; overflow: auto; overscroll-behavior: contain; }
  .sheet { display: grid; justify-items: start; gap: 14px; max-width: 700px; margin: 0 auto; padding: 34px 24px 80px; }
  .sheet > :global(:is(.quick, .kitty-empty, .error-banner)) { width: 100%; }
  .edited { justify-self: center; margin-bottom: 6px; color: var(--subtle); font-size: 13px; }
</style>
