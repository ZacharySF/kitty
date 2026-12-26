<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "../Icon.svelte";
  import { activeModules } from "../modules.svelte";
  import { matches } from "../notes/place";
  import { Written } from "../notes/written.svelte";
  import { searchPages } from "../places";
  import { navItem, viewEnabled } from "../workspace";
  import { CARDS, shownCards } from "./modes";
  import { linkOf, pageId, writtenId, writtenLabel } from "./pieces";

  /**
   * What goes on the board, while Home is edited. What is typed becomes a note on it, or finds a card, a page of the app
   * or anything written; Home's cards that are not on the board stand beside the field. Any of them is pressed or dragged.
   * Pictures are picked here too, besides being pasted or dropped.
   */
  let { on, dragging, quiet, onwrite, onadd, ontake, onpictures, onundo, ondone }: {
    /** What is on the board already. */
    on: ReadonlySet<string>;
    /** Whether something is in the hand: the bar gets out of the way. */
    dragging: boolean;
    /** The new mode's name is typed first. */
    quiet: boolean;
    onwrite: (text: string) => void;
    onadd: (id: string) => void;
    ontake: (event: PointerEvent, id: string) => void;
    onpictures: (files: File[]) => void;
    /** Takes the last change back; undefined when there is none. */
    onundo: (() => void) | undefined;
    ondone: () => void;
  } = $props();
  /** `id` is null for the row that writes the words down; `close`: its name starts with them. */
  type Row = { id: string | null; icon: string; label: string; note: string; close: boolean };
  const SHOWN = 7;
  const uid = $props.id();
  let text = $state("");
  /** The row the arrow keys chose; null until they do. */
  let chosen = $state<number | null>(null);
  const written = new Written();
  onMount(() => void written.loadAll());

  const spare = $derived(shownCards(CARDS.map((card) => card.id), activeModules.enabled).filter((card) => !on.has(card.id)));
  const words = $derived(text.trim().toLocaleLowerCase());
  const link = $derived(linkOf(text));
  const rows = $derived.by((): Row[] => {
    if (!words) return [];
    const named = (label: string) => words.split(/\s+/).every((word) => label.toLocaleLowerCase().includes(word));
    const all = [
      ...spare.filter((card) => named(card.label)).map((card) => ({ id: card.id as string, icon: navItem(card.view)!.icon, label: card.label as string, note: "Card" })),
      ...searchPages(activeModules.enabled, activeModules.views).filter((page) => page.id !== "today" && named(page.label)).map((page) => ({ id: pageId(page.id), icon: page.icon, label: page.label, note: "Shortcut" })),
      ...written.items.filter((item) => matches(item, words)).map((item) => ({ id: writtenId(item.kind, item.id), icon: navItem(item.kind)!.icon, label: item.title, note: writtenLabel(item.kind) })),
    ].filter((one) => !on.has(one.id)).map((one) => ({ ...one, close: one.label.toLocaleLowerCase().startsWith(words) }));
    const write = viewEnabled("quick-notes", activeModules.enabled) ? [link ? { id: null, icon: "link", label: link.label, note: "New link", close: false } : { id: null, icon: "quick-notes", label: text.trim(), note: "New note", close: false }] : [];
    return [...write, ...all.filter((one) => one.close), ...all.filter((one) => !one.close)].slice(0, SHOWN);
  });
  /** A name that starts with the words is what they mean until the arrow keys say otherwise. */
  const at = $derived(chosen ?? Math.max(0, rows.findIndex((row) => row.close)));
  $effect(() => { if (dragging) text = ""; });

  function pick(row: Row | undefined) {
    if (!row) return;
    if (row.id === null) onwrite(text.trim());
    else onadd(row.id);
    text = "";
    chosen = null;
    ready();
  }
  function key(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); pick(rows[at]); }
    else if (rows.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      chosen = (at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (text) { text = ""; chosen = null; }
      else ondone();
    }
  }
  let field = $state<HTMLInputElement>();
  let picker = $state<HTMLInputElement>();
  export function focus() { field?.focus({ preventScroll: true }); }
  /** The field is ready for the next words, except where that would open a keyboard over half the screen. */
  function ready() { if (window.matchMedia("(pointer: fine)").matches) focus(); }
  onMount(() => { if (!quiet) ready(); });
</script>

<div class="add pane" class:dragging role="group" aria-label="Add to home" data-drop="bar">
  {#if rows.length}
    <ul id={uid} role="listbox" aria-label="What to add">
      {#each rows as row, index (row.id)}
        <li role="option" id={`${uid}-${index}`} aria-selected={at === index}><button type="button" tabindex="-1" onpointerdown={(event) => { if (row.id) ontake(event, row.id); }} onclick={() => pick(row)}><Icon name={row.icon} size={16} /><span>{row.label}</span><small>{row.note}</small></button></li>
      {/each}
    </ul>
  {/if}
  <Icon name="quick-notes" size={17} />
  <input bind:this={field} bind:value={text} oninput={() => (chosen = null)} onkeydown={key} placeholder="Write something, or find a page" aria-label="Write something, or find a page" autocomplete="off"
    role="combobox" aria-expanded={rows.length > 0} aria-controls={uid} aria-autocomplete="list" aria-activedescendant={rows.length ? `${uid}-${at}` : undefined} />
  <div class="spare">
    {#each spare as card (card.id)}<button type="button" class="button" onpointerdown={(event) => ontake(event, card.id)} onclick={() => { onadd(card.id); ready(); }}><Icon name="plus" size={13} />{card.label}</button>{/each}
  </div>
  {#if viewEnabled("notes", activeModules.enabled)}
    <input bind:this={picker} type="file" accept="image/*" multiple hidden onchange={(event) => { onpictures([...event.currentTarget.files ?? []]); event.currentTarget.value = ""; }} />
    <button type="button" class="icon-button" aria-label="Add a picture" title="Picture · or paste one" onclick={() => picker?.click()}><Icon name="picture" size={17} /></button>
  {/if}
  {#if onundo}<button type="button" class="icon-button" aria-label="Undo" title="Undo · Ctrl Z" onclick={onundo}><Icon name="undo" size={17} /></button>{/if}
</div>

<style>
  .add {
    position: sticky;
    bottom: 14px;
    z-index: 8;
    display: flex;
    align-items: center;
    align-self: center;
    gap: 8px;
    width: min(1080px, 100%);
    margin-top: auto;
    padding: 7px 8px 7px 16px;
    background: var(--solid-panel);
    box-shadow: var(--overlay-shadow);
    transition: opacity var(--motion-ms, 140ms) ease;
    animation: arrive calc(var(--motion-ms, 140ms) * 2) cubic-bezier(0.22, 1, 0.36, 1);
  }
  .add:focus-within {
    border-color: var(--br-lineHot);
  }
  .add > :global(svg) {
    flex: none;
    color: var(--muted);
  }
  .add.dragging {
    opacity: 0.35;
  }
  @keyframes arrive {
    from {
      opacity: 0;
      transform: translateY(16px);
    }
  }
  /* The bar is the field's box. */
  :global(:root:root body) .add input[role] {
    flex: 1 1 240px;
    min-width: 200px;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    box-shadow: none;
  }
  .spare {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .spare button {
    cursor: grab;
    touch-action: pan-x;
  }
  ul {
    position: absolute;
    right: 0;
    bottom: calc(100% + 8px);
    left: 0;
    width: min(560px, 100%);
    margin: 0;
    padding: 6px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-menu);
    background: var(--solid-panel);
    box-shadow: var(--overlay-shadow);
    list-style: none;
  }
  li {
    border-radius: var(--r-item);
  }
  li button {
    display: flex;
    align-items: center;
    gap: 11px;
    width: 100%;
    min-height: 36px;
    padding: 0 11px;
    border-radius: var(--r-item);
    background: none;
    text-align: left;
  }
  li button:hover {
    background: var(--wash);
  }
  li span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  li small {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  li :global(svg) {
    flex: none;
    color: var(--muted);
  }
  @media (max-width: 760px) {
    .add {
      flex-wrap: wrap;
      bottom: 6px;
    }
    .spare {
      flex: 1 1 100%;
      order: 1;
      flex-wrap: nowrap;
      overflow-x: auto;
      scrollbar-width: none;
    }
    .spare button {
      flex: none;
    }
  }
</style>
