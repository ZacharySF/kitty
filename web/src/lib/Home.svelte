<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { bringsAddress, draggedText, inField, onFiles } from "./dragged";
  import BriefChip from "./goals/BriefChip.svelte";
  import AddBar from "./home/AddBar.svelte";
  import Board from "./home/Board.svelte";
  import { arrange, fit, free, order, saved, type Item, type Size } from "./home/board";
  import { CARD_VIEWS } from "./home/cards";
  import Paper from "./home/cards/Paper.svelte";
  import Picture from "./home/cards/Picture.svelte";
  import Shortcut from "./home/cards/Shortcut.svelte";
  import Sticky from "./home/cards/Sticky.svelte";
  import { addMode, MODE_NAME_MAX, modeName, removeMode, type HomeMode } from "./home/modes";
  import { homeModes, saveModes, useMode } from "./home/modes.svelte";
  import ModeStrip from "./home/ModeStrip.svelte";
  import { pastedPictures, readPicture } from "./home/picture";
  import { addressId, ASK, linkOf, NEW_NOTE, pictureId, pictureSize, pieceOf, SHORTCUT, standing, writtenId, type Piece } from "./home/pieces";
  import Icon from "./Icon.svelte";
  import { activeModules } from "./modules.svelte";
  import { createQuickNote, TINTS } from "./quickNotes";
  import RikaInput from "./rika/RikaInput.svelte";
  import { rika } from "./rika/session.svelte";
  import { standsForRika } from "./rika/standIn.svelte";
  import type { AnyView } from "./workspace";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /**
   * Home: the board of the mode you are in (home/modes.ts), on it one question with Rika's field, cards, notes and
   * whatever else was put there (home/pieces.ts). Edit (Ctrl + Shift + Space) changes nothing on the page but what the
   * pointer does: pieces are dragged and sized where they stand (home/Board.svelte), and a bar at the foot adds more.
   * Every change is saved as it is made, and Ctrl + Z takes it back.
   */
  let { revision, onview, onopenjob }: { revision: number; onview: (view: AnyView) => void; onopenjob: (id: number) => void } = $props();
  const pane = useWorkspaceContext();
  let root = $state<HTMLElement>();
  let field = $state<RikaInput>();
  let board = $state<Board>();
  let bar = $state<AddBar>();
  let editing = $state(false);
  let holding = $state(false);
  let error = $state("");
  /** The strip of modes: to switch, or to add one. */
  let strip = $state<"switch" | "add" | null>(null);

  const modes = $derived(homeModes());
  const mode = $derived(modes.mode);
  const stands = $derived(standing(mode, activeModules.enabled, activeModules.views));
  const pieces = $derived(stands.pieces);
  /** On the board but not saved with it yet: a note without words, a picture on its way to being stored. */
  let loose = $state.raw<readonly Item[]>([]);
  const isLoose = (id: string) => loose.some((one) => one.id === id);
  const items = $derived([...stands.items, ...loose]);
  const on = $derived(new Set(pieces.map((piece) => piece.id)));
  const known = $derived(new Map(pieces.map((piece) => [piece.id, piece])));
  const pieceFor = (id: string): Piece | null => known.get(id) ?? pieceOf(id, activeModules.enabled, activeModules.views);
  const waiting = $derived(rika.pending.length + rika.pendingPlans.length);
  standsForRika({ active: () => pane.active, focus: () => field?.focus() });

  export function focusSearch() { field?.focus(); }
  export async function edit() {
    // The field with the name goes without saying that it changed.
    if (typed !== null) rename();
    editing = !editing;
    naming = false;
    past = [];
    if (editing) return;
    await tick();
    if (document.activeElement === document.body) document.getElementById("main-content")?.focus({ preventScroll: true });
  }
  export function showModes() { strip = "switch"; }

  // ----------------------------------------------------------------- saving
  /** The modes before each change of this edit, for Undo. */
  let past = $state.raw<{ list: HomeMode[]; use: string }[]>([]);
  function save(list: HomeMode[], use = mode.id) {
    past = [...past, { list: modes.list, use: mode.id }];
    void saveModes(list, use);
  }
  function undo() {
    const last = past.at(-1);
    if (!last) return;
    past = past.slice(0, -1);
    void saveModes(last.list, last.use);
  }
  const change = (next: Partial<HomeMode>) => save(modes.list.map((item) => (item.id === mode.id ? { ...item, ...next } : item)));
  /** What is not drawn (its module is off) stays among the cards, and keeps its place. */
  const hidden = () => mode.cards.filter((id) => !on.has(id));
  function place(next: readonly Item[]) {
    const kept = next.filter((item) => !isLoose(item.id));
    loose = loose.map((one) => next.find((item) => item.id === one.id) ?? one);
    change({ cards: [...order(kept).map((item) => item.id).filter((id) => id !== ASK), ...hidden()], places: { ...mode.places, ...saved(kept) } });
  }
  const reorder = (ids: string[]) => change({ cards: [...ids.filter((id) => id !== ASK && !isLoose(id)), ...hidden()] });
  type Spot = { x: number; y: number };
  /** Something new stands with its middle at `at`, or as near as there is room; else in the first free place that nothing off was given. Nothing moves for it. */
  const stand = (id: string, size: Size, at?: Spot): Item =>
    at ? { id, ...free(items, size, { x: Math.round(at.x - size.w / 2), y: Math.round(at.y - size.h / 2) }) } : arrange([...items, ...stands.off, { id }].map((item) => item.id), saved([...items, ...stands.off]), () => size).at(-1)!;
  function add(id: string, size = pieceFor(id)!.size, at?: Spot) {
    change({ cards: [...mode.cards, id], places: { ...mode.places, ...saved([stand(id, size, at)]) } });
  }
  /** Something loose is saved under its own id, and stays the same on the page: words typed meanwhile are not lost. */
  function settle(from: string, id: string) {
    const item = loose.find((one) => one.id === from);
    if (!item) return;
    keys.set(id, keyOf(from));
    const next = items.map((one) => (one.id === from ? { ...item, id } : one));
    if (writing === from) writing = id;
    loose = loose.filter((one) => one.id !== from);
    place(next);
  }
  function remove(id: string) {
    if (isLoose(id)) { loose = loose.filter((one) => one.id !== id); return; }
    const { [id]: _, ...places } = mode.places ?? {};
    change({ cards: mode.cards.filter((card) => card !== id), places });
  }

  // ---------------------------------------------------------- notes on the board
  /** Each new note takes the next colour. */
  const tint = () => TINTS[mode.cards.filter((id) => id.startsWith("quick-")).length % TINTS.length];
  async function write(text: string, at?: Spot) {
    try {
      const note = await createQuickNote(text, tint());
      add(writtenId("quick-notes", note.id), linkOf(text) ? SHORTCUT : undefined, at);
      error = "";
    } catch (cause) { error = (cause as Error).message; }
  }
  /** The note whose words are being written. */
  let writing = $state<string | null>(null);
  async function press(id: string) {
    if (!id.startsWith("quick-")) return;
    writing = id;
    await tick();
    root?.querySelector<HTMLElement>(`[data-card="${id}"] textarea`)?.focus();
  }
  /** An empty note under the pointer, ready to be written. */
  function start(at: Spot) {
    const { size } = pieceOf(NEW_NOTE, activeModules.enabled, activeModules.views) ?? {};
    if (!size) return;
    drafts += 1;
    remove(NEW_NOTE);
    loose = [...loose, { id: NEW_NOTE, ...free(items, size, { x: at.x - 1, y: at.y - 1 }) }];
  }
  let drafts = 0;
  /** What a piece is known by on the page while its id changes. */
  const keys = new Map<string, string>();
  const keyOf = (id: string) => keys.get(id) ?? (id === NEW_NOTE ? `${NEW_NOTE}-${drafts}` : id);

  // ------------------------------------------------ pictures, and what is dragged in
  /** What each picture put here was given as: it is shown from that until the page is left. */
  const given = new Map<string, string>();
  onDestroy(() => given.forEach((url) => URL.revokeObjectURL(url)));
  async function show(files: Iterable<File>, at?: Spot) {
    for (const file of files) {
      try {
        const { url, width, height, keep } = await readPicture(file);
        const id = `image-new-${given.size}`, size = pictureSize(width, height, board?.column());
        given.set(id, url);
        loose = [...loose, at ? { id, ...fit(items, size, at) } : stand(id, size)];
        error = "";
        keep().then((image) => settle(id, pictureId(image)), (cause: Error) => { remove(id); error = cause.message; });
      } catch (cause) { error = (cause as Error).message; }
    }
  }
  function paste(event: ClipboardEvent) {
    const data = event.clipboardData;
    if (!editing || !pane.active || !data) return;
    const files = pastedPictures(data);
    if (files.length) { event.preventDefault(); void show(files); }
  }
  // A picture let go here is always meant for the board; one pasted, only while it is edited.
  $effect(() => onFiles((files, at) => { if (pane.active && (at || editing)) void show(files, at && board?.under(at)); }));
  const brings = (event: DragEvent) => pane.active && (bringsAddress(event) || (editing && event.dataTransfer!.types.includes("text/plain") && !inField(event)));
  function over(event: DragEvent) {
    if (!brings(event)) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = "copy";
  }
  function drop(event: DragEvent) {
    if (!brings(event)) return;
    event.preventDefault();
    const data = event.dataTransfer!, at = board?.under(event);
    if (data.files.length) return void show([...data.files], at);
    // A picture is always meant for the board; a link may have been dragged by accident.
    const text = editing ? draggedText(data) : "";
    if (!text || text.startsWith("file:")) return;
    const address = linkOf(text)?.href ?? "", own = address.startsWith(`${location.origin}/`) ? addressId(new URL(address).hash.slice(1)) : null;
    if (!own || !pieceFor(own)) void write(text, at);
    else if (!on.has(own)) add(own, undefined, at);
  }

  // ------------------------------------------------------------------ modes
  /** The name while it is typed. */
  let typed = $state<string | null>(null);
  function rename() {
    const label = modeName(typed ?? "");
    typed = null;
    if (label && label !== mode.name) change({ name: label });
  }
  /** A new mode's name is typed first; Enter goes on to what it shows. */
  let naming = $state(false);
  function addNew(from: HomeMode) {
    strip = null;
    const next = addMode(modes.list, from);
    if (next === modes.list) return;
    save(next, next[next.length - 1].id);
    // An empty one is named and filled at once.
    if (!from.cards.length) editing = naming = true;
  }
  function dropMode(gone: HomeMode) {
    const next = removeMode(modes.list, gone.id);
    save(next, gone.id === mode.id ? next[0].id : mode.id);
  }
  function name(node: HTMLInputElement) {
    if (naming) node.select();
  }
  function keydown(event: KeyboardEvent) {
    if (!editing || !pane.active || holding || strip || event.defaultPrevented) return;
    const text = event.target instanceof HTMLElement && event.target.matches("input, textarea") && (event.target as HTMLInputElement).value;
    if (event.key === "Escape") void edit();
    else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z" && !text) { event.preventDefault(); undo(); }
  }
</script>

<svelte:window onkeydown={keydown} onpaste={paste} ondragover={over} ondrop={drop} />

<div class="home" bind:this={root}>
  <header>
    <nav aria-label="Modes">
      {#each modes.list as item (item.id)}
        {#if editing && item.id === mode.id}
          <span class="mode name"><span aria-hidden="true">{typed ?? item.name}</span><input use:name value={typed ?? item.name} maxlength={MODE_NAME_MAX} aria-label="This mode's name"
            oninput={(event) => (typed = event.currentTarget.value)} onchange={rename} onkeydown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); bar?.focus(); } }} /></span>
        {:else}
          <!-- The one you are in is this page's name. -->
          <button type="button" class="mode choice" aria-current={item.id === mode.id ? "true" : undefined} data-calls-sidebar={item.id === mode.id || undefined}
            onclick={(event) => (item.id === mode.id ? pane.callSidebar(!event.detail) : void useMode(item.id))}>{item.name}</button>
        {/if}
      {/each}
      <button type="button" class="icon-button" aria-label="More modes" title="Modes · Ctrl Shift M" onclick={() => (strip = "add")}><Icon name="plus" size={16} /></button>
    </nav>
    {#if error}<p role="alert">{error}</p>{/if}
    {#if editing}<button type="button" class="button primary" title="Esc" onclick={edit}>Done</button>
    {:else}<button type="button" class="icon-button" aria-label="Edit home" title="Edit · Ctrl Shift Space" onclick={edit}><Icon name="customise" size={17} /></button>{/if}
  </header>

  <Board bind:this={board} bind:holding {items} {editing} {keyOf} label={(id) => pieceFor(id)?.label ?? ""} least={(id) => pieceFor(id)!.least}
    onplace={place} onorder={reorder} onremove={remove} onwrite={start} onpress={(id) => void press(id)}>
    {#snippet piece(id, rows)}
      {@const one = pieceFor(id)}
      {#if one?.kind === "written" && one.view === "quick-notes"}
        <div class="piece" class:editing><Sticky id={one.item} tint={tint()} writing={writing === id} {revision} onkept={(note) => settle(NEW_NOTE, writtenId("quick-notes", note))} onwriting={(on) => (writing = on ? id : null)} onempty={() => remove(NEW_NOTE)} /></div>
      {:else if one}
        <div class="piece" inert={editing}>
          {#if one.kind === "ask"}
            <section class="ask">
              <h1>What do you want to do?</h1>
              <RikaInput bind:this={field} large onsent={() => onview("rika")} />
              <div class="notes">
                {#if waiting}<button type="button" class="button" onclick={() => onview("rika")}>Rika is waiting for you</button>{/if}
                <BriefChip />
              </div>
            </section>
          {:else if one.kind === "card"}
            {@const View = CARD_VIEWS[one.card.id]}
            <View card={one.card} {rows} {revision} {onview} {onopenjob} />
          {:else if one.kind === "picture"}<Picture image={one.image} given={given.get(keyOf(id))} />
          {:else if one.kind === "go"}<Shortcut icon={one.page.icon} label={one.page.label} href={`#${one.page.id}`} />
          {:else if one.item !== null}<Paper view={one.view} item={one.item} tone={one.tone} {rows} {revision} />{/if}
        </div>
      {/if}
    {/snippet}
  </Board>

  {#if editing}
    <AddBar bind:this={bar} {on} dragging={holding} quiet={naming} onwrite={(text) => void write(text)} onadd={add} onpictures={(files) => void show(files)} ontake={(event, id) => board?.bring(event, id, pieceFor(id)!.size)}
      onundo={past.length ? undo : undefined} ondone={edit} />
  {/if}
</div>
{#if strip}<ModeStrip adding={strip === "add"} onuse={(id) => { strip = null; void useMode(id); }} onadd={addNew} onremove={dropMode} onclose={() => (strip = null)} />{/if}

<style>
  .home {
    display: flex;
    flex-direction: column;
    max-width: 1640px;
    min-height: 100%;
    margin-inline: auto;
    padding: 0 var(--home-edge, 12px) 16px;
  }
  header,
  nav {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  header {
    justify-content: space-between;
    min-height: 48px;
    padding-inline: calc(var(--gap) / 2);
  }
  nav {
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  header p {
    flex: 1;
    margin: 0;
    color: var(--danger, var(--accent));
    text-align: right;
  }
  .mode {
    height: 32px;
    padding: 0 11px;
    border-radius: var(--r-control);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
    white-space: nowrap;
  }
  .mode:is(:hover, [aria-current="true"]) {
    color: var(--ink);
  }
  /* The name is typed over where it stands: the field lies over the word and has its size. */
  .name {
    position: relative;
    flex: none;
    min-width: 34px;
    line-height: 32px;
  }
  .name span {
    visibility: hidden;
    white-space: pre;
  }
  :global(:root body) .name input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 32px;
    padding: 0 11px;
    border: 0;
    outline: none;
    background: var(--chosen);
    box-shadow: none;
    color: var(--ink);
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  :global(:root body) .name input:focus {
    box-shadow: inset 0 0 0 1.5px var(--br-lineHot);
  }
  .piece {
    height: 100%;
  }
  /* A note's text, or the link it is, is taken by its card until it is pressed, so the whole note can be dragged. */
  .piece.editing :global(:is(textarea:not(:focus), a)) {
    pointer-events: none;
  }
  .ask {
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 20px;
    height: 100%;
    padding-inline: 8px;
  }
  :global(:root body) .ask h1 {
    margin: 0;
    font-size: clamp(27px, 3vw, 40px);
    font-weight: 500;
    line-height: 1.15;
    text-align: center;
    text-wrap: balance;
  }
  .ask > :global(.rika-compose) {
    width: min(760px, 100%);
  }
  .notes {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 32px;
  }
  .notes:empty {
    display: none;
  }
  @media (max-width: 760px) {
    .home {
      padding-inline: 6px;
    }
    .ask {
      gap: 18px;
      padding-block: 4vh 3vh;
    }
  }
</style>
