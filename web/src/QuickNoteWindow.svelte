<script lang="ts">
  import { onMount, tick } from "svelte";
  import { fade } from "svelte/transition";
  import ClassPicker from "./lib/ClassPicker.svelte";
  import Icon from "./lib/Icon.svelte";
  import { onBlockChange } from "./lib/live";
  import { still } from "./lib/motion";
  import { shortTime } from "./lib/notes/place";
  import { QuickDraft } from "./lib/notes/quickDraft.svelte";
  import QuickText from "./lib/notes/QuickText.svelte";
  import { getQuickNote, listQuickNotes, noteTitle, takeWindowClass, TINTS, type QuickNote } from "./lib/quickNotes";
  import OverflowMenu from "./lib/ui/OverflowMenu.svelte";

  const shown = () => Number(/^#quick-note\/([1-9][0-9]{0,15})$/.exec(window.location.hash)?.[1] ?? 0);
  // Saving a new note names it in the address, so a reload shows it again.
  const saved = (note: QuickNote) => { if (shown() !== note.id) history.replaceState(null, "", `#quick-note/${note.id}`); };
  const wanted = shown();
  /** The note in this window; a new note has the class the window that opened it gave. */
  let draft = $state.raw<QuickDraft | null>(wanted ? null : new QuickDraft(null, saved, takeWindowClass()));
  let missing = $state(false);
  /** The latest ones stand under a note without words, and `chosen` is the one the arrows are on. */
  const LATEST = 6;
  let notes = $state.raw<QuickNote[]>([]), chosen = $state(-1), now = $state.raw(new Date());
  const empty = $derived(!!draft && !draft.body);
  const latest = $derived(empty ? notes.filter((note) => note.id !== draft?.note?.id).slice(0, LATEST) : []);
  $effect(() => { if (empty) load(); else chosen = -1; });
  function load() { listQuickNotes().then((all) => { notes = all; }, () => { /* The note can be written without them. */ }); }

  /** The foot is there for a pointer that moves over the note, not for one that lies there while he writes. */
  let near = $state(false);
  let at = "";
  function moved(event: PointerEvent) {
    const here = `${event.clientX} ${event.clientY}`;
    if (at && here !== at) near = true;
    at = here;
  }
  function left() { near = false; at = ""; }
  /** A list or menu of the foot that closes gives the keyboard to its button; here he writes on. */
  let page: HTMLElement;
  function back(event: FocusEvent) {
    if ((event.relatedTarget as Element | null)?.closest(".kitty-popover") && !(event.target as Element).closest(".kitty-popover"))
      void tick().then(() => page.querySelector("textarea")?.focus());
  }

  /** What could not be saved says so once and stays; asked again, it is let go. */
  let told: QuickDraft | null = null;
  async function leave() {
    const left = draft;
    if (!left || await left.leave() || left === told) return true;
    told = left;
    return false;
  }
  async function close() { if (await leave()) go(); }
  /** The window goes. The one a key brings is only hidden, by a way that leads nowhere (desktop/src/note.rs), and out of sight it gets a new note.
   *  It says in the same way when it can be written in. */
  const stays = document.documentElement.dataset.stays !== undefined;
  function go() {
    if (stays) location.assign("/quick-note-away");
    else window.close();
  }
  /** Another note in this window, or a new one. */
  async function turn(to: QuickNote | null) {
    if (!(await leave())) return;
    missing = false;
    chosen = -1;
    left();
    draft = new QuickDraft(to, saved);
    history.replaceState(null, "", to ? `#quick-note/${to.id}` : "#quick-note");
  }
  function key(event: KeyboardEvent) {
    if (!latest.length || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (event.key === "ArrowDown") chosen = Math.min(chosen + 1, latest.length - 1);
    else if (event.key === "ArrowUp") chosen = Math.max(chosen - 1, -1);
    else if (event.key === "Enter" && latest[chosen]) void turn(latest[chosen]);
    else return;
    event.preventDefault();
  }
  function shortcut(event: KeyboardEvent) {
    if (event.key.toLowerCase() !== "n" || !event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (!event.repeat) void turn(null);
  }
  async function remove() {
    if (!draft || (draft.body.trim() && !window.confirm(`Delete “${noteTitle(draft.body)}”?`))) return;
    if (await draft.remove()) go();
  }
  onMount(() => {
    // Edits from any other window arrive live; the draft keeps what is typed here.
    const stop = onBlockChange((change) => {
      const id = shown();
      if (empty && (!change || change.root?.type === "quick_note")) load();
      if (id && (!change || (change.root?.type === "quick_note" && change.root.number === id)))
        getQuickNote(id).then((found) => { if (found.id === shown()) draft?.receive(found); }).catch(() => { /* Deleted elsewhere: the text stays here. */ });
    });
    if (wanted) getQuickNote(wanted).then((found) => { draft = new QuickDraft(found, saved); })
      .catch(() => { missing = true; history.replaceState(null, "", "#quick-note"); draft = new QuickDraft(null, saved); });
    // A window that waited out of sight may come on another day.
    const seen = () => {
      if (document.visibilityState === "visible") now = new Date();
      else if (stays) void turn(null);
      else void draft?.flush();
    };
    const gone = () => void draft?.flush();
    // The desktop app never closes this window itself: it asks, and the window goes once its words are kept (desktop/src/note.rs).
    const away = (event: Event) => { event.preventDefault(); void close(); };
    document.addEventListener("visibilitychange", seen);
    if (stays) location.assign("/quick-note-ready");
    window.addEventListener("pagehide", gone);
    window.addEventListener("kitty:away", away);
    window.addEventListener("kitty:left", left);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("pagehide", gone);
      window.removeEventListener("kitty:away", away);
      window.removeEventListener("kitty:left", left);
      draft?.dispose();
    };
  });
</script>

<svelte:window onkeydown={shortcut} />
<svelte:head><title>{draft?.note ? noteTitle(draft.body) : "Quick note"} · rika!</title></svelte:head>
<main bind:this={page} onpointermove={moved} onpointerdown={() => (near = true)} onpointerleave={(event) => { if (event.pointerType !== "touch") left(); }} oninput={() => (near = false)}>
  {#if draft}
    {@const open = draft}
    {#key open}
      <QuickText draft={open} autofocus onescape={() => void close()} onkey={key} active={latest[chosen] && `latest-${chosen}`}>
        {#if missing}<p role="status">That note was deleted. This is a new one.</p>{/if}
        {#if latest.length}
          <!-- svelte-ignore a11y_interactive_supports_focus (the note keeps the keyboard) -->
          <div class="latest" role="listbox" aria-label="Latest quick notes" onmousedown={(event) => event.preventDefault()} out:fade={{ duration: still() ? 0 : 180 }}>
            {#each latest as note, index (note.id)}
              <!-- svelte-ignore a11y_click_events_have_key_events (keys are handled in the note) -->
              <div id={`latest-${index}`} class="choice" role="option" tabindex="-1" aria-selected={chosen === index} onclick={() => void turn(note)}><span>{noteTitle(note.body)}</span><small>{shortTime(note.updated_at, now)}</small></div>
            {/each}
          </div>
        {/if}
        <footer onfocusin={back} class:near class:filed={open.subject !== null}>
          <ClassPicker value={open.subject} onchange={(subject_id) => void open.set({ subject_id })} variant="chip" />
          <OverflowMenu label="Note actions" items={[
            { label: open.pinned ? "Unpin" : "Pin to top", onselect: () => void open.set({ pinned: !open.pinned }) },
            { separator: true, label: "Colour" },
            ...TINTS.map((tint) => ({ label: tint[0].toUpperCase() + tint.slice(1), checked: open.tint === tint, onselect: () => void open.set({ tint }) })),
            { separator: true },
            { label: "Delete…", danger: true, onselect: () => void remove() },
          ]} />
          <button type="button" class="icon-button" title="Close · Esc" aria-label="Close note window" onclick={() => void close()}><Icon name="close" size={14} /></button>
        </footer>
      </QuickText>
    {/key}
  {/if}
</main>

<style>
  main { display: flex; flex-direction: column; height: 100dvh; overflow: hidden; background: var(--solid-panel); }
  main > :global(.quick) { flex: 1; border-radius: 0; }
  main :global(.kitty-popover) { text-shadow: none; }
  :global(:root body) main > :global(.quick .text) { min-height: 0; padding: 18px 20px; field-sizing: fixed; font-size: 16.5px; }
  /* Lines under the note, not an overlay of their own. */
  :global(:root body) .latest { flex: none; padding: 0 8px 6px; border: 0; border-radius: 0; background: none; box-shadow: none; color: var(--muted); backdrop-filter: none; -webkit-backdrop-filter: none; }
  .latest > div { display: flex; align-items: baseline; gap: 12px; padding: 7px 12px; border-radius: var(--r-item); font-size: var(--fs-control); cursor: pointer; }
  .latest > div[aria-selected="true"] { box-shadow: none; }
  .latest span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .latest small { flex: none; color: var(--subtle); font-size: var(--fs-label); }
  footer { display: flex; align-items: center; gap: 2px; padding: 6px 8px 6px 16px; }
  footer > :global(.class-picker) { margin-right: auto; }
  /* Its controls come for the pointer and for Tab; at rest only the name of the note's class stands there. */
  footer > :global(:is(.class-picker, .icon-button)), footer :global(.select-trigger .chev) { opacity: 0; transition: opacity var(--motion-ms, 150ms) ease; }
  footer:is(.near, :focus-within) :global(:is(.class-picker, .icon-button, .select-trigger .chev)), .filed > :global(.class-picker) { opacity: 1; }
  footer > :global(.class-picker.none .select-trigger) { color: var(--muted); }
  p { margin: 0; padding: 8px 20px 0; color: var(--muted); }
  /* The desktop app's floating note shows the desktop through it, and its words get an edge. */
  :global(:root[data-window="transparent"][data-surface="quick-note"]) main { background: color-mix(in srgb, var(--solid-panel) 30%, transparent); }
  :global(:root[data-window="transparent"][data-surface="quick-note"]) main > :global(.quick) { text-shadow: 0 1px 2px var(--solid-void), 0 0 2px var(--solid-void); }
</style>
