<script lang="ts">
  import { tick, untrack, type Snippet } from "svelte";
  import { prefersReducedMotion } from "../appearance";
  import Icon from "../Icon.svelte";
  import { beginDrag } from "../pointerDrag";
  import { arrange, COLUMNS, grow, move, ROW, saved, step, type Item, type Size } from "./board";
  import { moveCard } from "./modes";
  import { ASK } from "./pieces";

  /**
   * The board Home's pieces stand on. In a wide window each stands where it was put; in a narrow one they follow each
   * other in reading order. While editing, a piece is dragged from anywhere on it, pulled larger by its corner, or moved
   * with the arrow keys (with Shift: its size). The others make way as it passes and come back when it leaves. Whatever
   * changes the board, every piece slides from where it was to where it is.
   */
  let { items, editing, holding = $bindable(false), label, least, keyOf, piece, onplace, onorder, onremove, onpress, onwrite }: {
    items: readonly Item[];
    editing: boolean;
    /** Whether a piece is in the hand. */
    holding?: boolean;
    label: (id: string) => string;
    least: (id: string) => Size;
    /** What a piece is kept by while its id changes: a new note gets its number while it is being written. */
    keyOf: (id: string) => string;
    /** Draws a piece; the number is how many rows of a list it has room for. */
    piece: Snippet<[string, number]>;
    onplace: (items: readonly Item[]) => void;
    onorder: (ids: string[]) => void;
    onremove: (id: string) => void;
    /** Pressed without being dragged. */
    onpress: (id: string) => void;
    /** Two presses on an empty spot. */
    onwrite: (at: { x: number; y: number }) => void;
  } = $props();

  /** From this width on every piece stands where it was put. */
  const WIDE = 760;
  /** Free rows under the lowest piece while editing, and how far under it a piece may be dragged. */
  const SPARE = 14;
  let board = $state<HTMLElement>();
  let width = $state(0);
  const wide = $derived(width >= WIDE);
  let held = $state.raw<{ id: string; items: readonly Item[]; sizing: boolean } | null>(null);
  /** Whether a finger works the board: it needs a handle, and cannot point at a piece to see what it can do. */
  let finger = $state(window.matchMedia("(pointer: coarse)").matches);
  let touched = -Infinity;
  function feel(event: PointerEvent) {
    if (event.pointerType === "touch") { finger = true; touched = event.timeStamp; }
    // A tap can be followed by a mouse's events of its own.
    else if (event.timeStamp - touched > 1000) finger = false;
  }
  $effect(() => { holding = held !== null; });
  const shown = $derived(held?.items ?? items);
  const rows = $derived(Math.max(...shown.map((item) => item.y + item.h)));
  /** A card's rows are 33 px; its band, name and edges take 104. In a narrow window it is as tall as what it holds. */
  const room = (item: Item) => (wide ? Math.max(1, Math.floor((item.h * ROW - 104) / 33)) : 5);

  /** The page keeps the pieces in reading order, but not while editing: one that moved in the page would lose the focus. */
  let sequence = $state.raw<string[]>([]);
  $effect.pre(() => { sequence = editing ? untrack(() => items.map((item) => item.id)) : []; });
  const drawn = $derived.by(() => {
    if (!wide || !sequence.length) return shown;
    const rank = (item: Item) => (sequence.includes(item.id) ? sequence.indexOf(item.id) : sequence.length);
    return [...shown].sort((a, b) => rank(a) - rank(b));
  });

  const slots = () => [...board!.querySelectorAll<HTMLElement>(":scope > [data-card]")];
  const slotOf = (id: string) => slots().find((slot) => slot.dataset.card === id);

  // ---------------------------------------------------------------- gliding
  const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
  let before: Map<HTMLElement, DOMRect> | null = null;
  /** The piece just let go, over the others until it has landed. */
  let landing = "";
  $effect.pre(() => {
    void drawn;
    before = untrack(() => board && new Map(slots().map((slot) => [slot, slot.getBoundingClientRect()]))) ?? null;
  });
  $effect(() => {
    void drawn;
    const was = before;
    before = null;
    if (was) untrack(() => glide(was));
  });
  function glide(was: Map<HTMLElement, DOMRect>) {
    const still = prefersReducedMotion();
    for (const slot of slots()) {
      const id = slot.dataset.card;
      if (held && !held.sizing && id === held.id) { follow(); continue; }
      slot.style.transform = "";
      for (const run of slot.getAnimations()) if (run.id === "glide") run.cancel();
      if (still) continue;
      const from = was.get(slot), to = slot.getBoundingClientRect();
      if (from && Math.hypot(from.x - to.x, from.y - to.y) < 0.5) continue;
      const start = from ? { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` } : { opacity: 0, transform: "scale(0.96)" };
      const run = slot.animate([start, { opacity: 1, transform: "none" }], { duration: 280, easing: EASE });
      run.id = "glide";
      if (id !== landing) continue;
      slot.style.zIndex = "4";
      run.onfinish = run.oncancel = () => (slot.style.zIndex = "");
    }
    if (!held) landing = "";
  }

  // --------------------------------------------------------------- dragging
  /** The pointer, and where on the piece it took hold, from the piece's top left. */
  let hand = { x: 0, y: 0 }, grab = { x: 0, y: 0 };
  /** Keeps the held piece under the pointer, wherever its place on the board is by then. */
  function follow() {
    const slot = held && slotOf(held.id);
    if (!slot) return;
    const box = board!.getBoundingClientRect();
    slot.style.transform = `translate(${hand.x - grab.x - box.x - slot.offsetLeft}px, ${hand.y - grab.y - box.y - slot.offsetTop}px)`;
  }
  /** In a narrow window: the piece whose place is under the pointer lets the held one pass. */
  function pass(list: readonly Item[], id: string): readonly Item[] {
    const box = board!.getBoundingClientRect();
    const x = hand.x - box.x, y = hand.y - box.y;
    const over = slots().find((slot) => x >= slot.offsetLeft && x < slot.offsetLeft + slot.offsetWidth && y >= slot.offsetTop && y < slot.offsetTop + slot.offsetHeight)?.dataset.card;
    if (!over || over === id || over === ASK) return list;
    const ids = list.map((item) => item.id);
    const before = ids.indexOf(over) > ids.indexOf(id) ? ids[ids.indexOf(over) + 1] ?? null : over;
    return moveCard(ids, id, before).map((one) => list.find((item) => item.id === one)!);
  }
  const same = (a: readonly Item[], b: readonly Item[]) => a.every((item, at) => { const other = b[at]; return item.id === other.id && item.x === other.x && item.y === other.y && item.w === other.w && item.h === other.h; });

  function carry(event: PointerEvent, id: string, base: readonly Item[], click?: () => void) {
    const page = board!.closest<HTMLElement>(".page-body")!;
    const lowest = Math.max(0, ...base.filter((item) => item.id !== id).map((item) => item.y + item.h)) + SPARE;
    let frame = 0;
    // A piece taken near an edge does not scroll the page until it has been away from there.
    let away = false;
    const place = () => {
      if (!board) return;
      const box = board.getBoundingClientRect();
      const next = wide
        ? move(base, id, { x: Math.round(((hand.x - grab.x - box.x) / box.width) * COLUMNS), y: Math.min(lowest, Math.round((hand.y - grab.y - box.y) / ROW)) })
        : pass(held!.items, id);
      if (!same(next, held!.items)) held = { ...held!, items: next };
      follow();
    };
    /** Near the page's top or bottom edge the piece takes the page along, as far as the board goes. The wheel scrolls under it. */
    let seen = page.scrollTop;
    const roll = () => {
      if (!board) return;
      frame = requestAnimationFrame(roll);
      const box = page.getBoundingClientRect();
      const pull = hand.y < box.y + 60 ? -1 : hand.y > box.bottom - 60 ? 1 : 0;
      if (!pull) away = true;
      else if (away && (pull < 0 || board.getBoundingClientRect().bottom > box.bottom - 60)) page.scrollTop += pull * 9;
      if (page.scrollTop === seen) return;
      seen = page.scrollTop;
      place();
    };
    beginDrag(event, {
      start: (x, y) => { hand = { x, y }; held = { id, items: base, sizing: false }; roll(); },
      move: (x, y) => { hand = { x, y }; place(); },
      drop: (zone) => {
        cancelAnimationFrame(frame);
        const next = held!.items;
        landing = id;
        held = null;
        if (!items.some((item) => item.id === id)) {
          // The browser takes letting go over the button it was dragged from for a press of it. That click, if there is
          // one, comes before the next press begins; one from the keyboard has no detail.
          const press = (event: MouseEvent) => { if (event.detail) event.stopPropagation(); };
          window.addEventListener("click", press, { capture: true, once: true });
          window.addEventListener("pointerdown", () => window.removeEventListener("click", press, true), { capture: true, once: true });
          // Let go over the bar it goes back.
          if (zone === "bar") return;
        }
        if (wide) onplace(next);
        else onorder(next.map((item) => item.id));
      },
      cancel: () => { cancelAnimationFrame(frame); landing = id; held = null; },
      click,
    });
  }
  function take(event: PointerEvent, item: Item) {
    const on = event.target as HTMLElement;
    // A finger scrolls the page from anywhere but the handle. In the text being written the pointer selects words.
    if (!editing || event.button || on.closest("button") || on === document.activeElement?.closest("textarea")) return;
    if ((event.pointerType === "touch" && !on.closest(".grip")) || (!wide && item.id === ASK)) return;
    event.preventDefault();
    const slot = event.currentTarget as HTMLElement, box = slot.getBoundingClientRect();
    slot.focus({ preventScroll: true });
    grab = { x: event.clientX - box.x, y: event.clientY - box.y };
    carry(event, item.id, items, () => onpress(item.id));
  }
  /** Something new, dragged onto the board from outside it. */
  export function bring(event: PointerEvent, id: string, size: Size) {
    if (event.pointerType === "touch") return;
    grab = { x: ((size.w / COLUMNS) * width) / 2, y: 22 };
    carry(event, id, arrange([...items.map((item) => item.id), id], saved(items), () => size));
  }
  function pull(event: PointerEvent, item: Item) {
    event.preventDefault();
    event.stopPropagation();
    const base = items;
    const from = { x: event.clientX, y: event.clientY - board!.getBoundingClientRect().y };
    beginDrag(event, {
      start: () => { held = { id: item.id, items: base, sizing: true }; },
      move: (x, y) => {
        const box = board!.getBoundingClientRect();
        const next = grow(base, item.id, { w: item.w + Math.round(((x - from.x) / box.width) * COLUMNS), h: item.h + Math.round((y - box.y - from.y) / ROW) }, least(item.id));
        if (!same(next, held!.items)) held = { ...held!, items: next };
      },
      drop: () => { const next = held!.items; held = null; onplace(next); },
      cancel: () => { held = null; },
    });
  }

  // ----------------------------------------------------------- the keyboard
  async function key(event: KeyboardEvent, item: Item) {
    if (!editing || event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      if (item.id !== ASK) onremove(item.id);
      return;
    }
    const x = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const y = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!x && !y) return;
    event.preventDefault();
    if (!wide) {
      const ids = items.map((one) => one.id), to = ids.indexOf(item.id) + x + y;
      if (item.id === ASK || to < 1 || to >= ids.length) return;
      onorder(moveCard(ids, item.id, x + y < 0 ? ids[to] : ids[to + 1] ?? null));
      await tick();
      slotOf(item.id)?.focus();
      return;
    }
    const next = event.shiftKey ? grow(items, item.id, { w: item.w + x, h: item.h + y }, least(item.id)) : step(items, item.id, x, y);
    if (!same(next, items)) onplace(next);
  }
  /** The column and row under the pointer; none in a narrow window, where nothing stands at a place of its own. */
  export function under(event: { clientX: number; clientY: number }) {
    if (!wide) return undefined;
    const box = board!.getBoundingClientRect();
    return { x: Math.round(((event.clientX - box.x) / box.width) * COLUMNS), y: Math.round((event.clientY - box.y) / ROW) };
  }
  /** How many rows a column is wide by now; a narrow window tells nothing about the board. */
  export function column() { return wide ? width / COLUMNS / ROW : undefined; }
  function write(event: MouseEvent) {
    const at = editing && event.target === board && under(event);
    if (at) onwrite(at);
  }
</script>

<svelte:window onpointerdowncapture={editing ? feel : undefined} onpointermovecapture={editing ? feel : undefined} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="board" class:wide class:editing class:finger class:holding={held} bind:this={board} bind:clientWidth={() => width, (value) => { if (value) width = value; }}
  style:--columns={COLUMNS} style:--row={`${ROW}px`} style:--rows={rows} style:--spare={SPARE} ondblclick={write}>
  {#if held && wide && !held.sizing}
    {@const place = held.items.find((item) => item.id === held!.id)!}
    <div class="spot" style:--x={place.x} style:--y={place.y} style:--w={place.w} style:--h={place.h}></div>
  {/if}
  {#each drawn as item (keyOf(item.id))}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="slot" class:held={held?.id === item.id && !held.sizing} class:sizing={held?.id === item.id && held.sizing} data-card={item.id}
      style:--x={item.x} style:--y={item.y} style:--w={item.w} style:--h={item.h} role={editing ? "group" : undefined} tabindex={editing ? 0 : undefined}
      aria-label={editing ? `${label(item.id)}. Arrow keys move it${wide ? ", with Shift they size it" : ""}.` : undefined}
      onpointerdown={(event) => take(event, item)} onkeydown={(event) => void key(event, item)}>
      <div class="hold">{@render piece(item.id, room(item))}</div>
      {#if editing}
        {#if item.id !== ASK || wide}<span class="grip" aria-hidden="true"><Icon name="grip" size={18} /></span>{/if}
        {#if item.id !== ASK}<button type="button" class="off" aria-label={`Take ${label(item.id)} off home`} title="Take off" onclick={() => onremove(item.id)}><Icon name="close" size={14} /></button>{/if}
        {#if wide}<span class="corner" aria-hidden="true" onpointerdown={(event) => pull(event, item)}></span>{/if}
      {/if}
    </div>
  {/each}
</div>

<style>
  .board {
    position: relative;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(310px, 100%), 1fr));
    grid-auto-rows: 1fr;
    gap: var(--gap);
  }
  .board:not(.wide) {
    --picture-most: 420px;
  }
  .board:not(.wide) > [data-card="ask"] {
    grid-column: 1 / -1;
  }
  /* A piece fills the place it was given; in a narrow window it is as tall as it needs. */
  .wide {
    --card-least: 0;
    --piece-height: 100%;
    display: block;
    height: calc(var(--rows) * var(--row));
  }
  .wide.editing {
    height: calc((var(--rows) + var(--spare)) * var(--row));
  }
  /* The places there are, while editing: a dot where every other column and row meet. */
  .wide::before {
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--ink) 34%, transparent) 1px, transparent 1.5px) 0 0 / calc(100% / var(--columns) * 2) calc(var(--row) * 2);
    opacity: 0;
    content: "";
    pointer-events: none;
    transition: opacity calc(var(--motion-ms, 140ms) * 2) ease;
  }
  .wide.editing::before {
    opacity: 1;
  }
  .slot {
    position: relative;
    min-width: 0;
    border-radius: var(--r-panel);
  }
  .wide > :is(.slot, .spot) {
    position: absolute;
    top: calc(var(--y) * var(--row));
    left: calc(var(--x) / var(--columns) * 100%);
    width: calc(var(--w) / var(--columns) * 100%);
    height: calc(var(--h) * var(--row));
    padding: calc(var(--gap) / 2);
  }
  /* A menu opened in one piece, and Rika's field grown by a long text, lie over the pieces around them. */
  .slot[data-card="ask"] {
    z-index: 1;
  }
  .slot:focus-within {
    z-index: 2;
  }
  .hold {
    height: 100%;
    border-radius: var(--r-panel);
  }
  .spot::before {
    display: block;
    height: 100%;
    border-radius: var(--r-panel);
    background: color-mix(in srgb, var(--ink) 9%, transparent);
    content: "";
  }
  .editing {
    user-select: none;
  }
  .editing .slot {
    cursor: grab;
  }
  .editing .slot:focus-visible {
    outline: none;
  }
  .editing:not(.holding) .slot:is(:hover, :focus-within) > .hold {
    outline: 1.5px solid color-mix(in srgb, var(--ink) 34%, transparent);
    outline-offset: 0;
  }
  .editing .slot:focus-visible > .hold {
    outline: 2px solid var(--accent);
  }
  .editing.holding,
  .editing.holding .slot {
    cursor: grabbing;
  }
  /* A layer of its own: it is drawn once and only moved. */
  .slot.held {
    z-index: 5;
    pointer-events: none;
    will-change: transform;
  }
  .held :global(.pane) {
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  .hold {
    transition: scale var(--motion-ms, 140ms) ease, box-shadow var(--motion-ms, 140ms) ease;
  }
  /* In the hand it is solid, whatever the theme's cards let through. */
  .held > .hold {
    background: var(--solid-panel);
    box-shadow: 0 22px 48px rgb(0 0 0 / 0.34);
    scale: 1.015;
  }
  .wide > .sizing {
    z-index: 5;
    transition: width 110ms ease-out, height 110ms ease-out;
  }
  /* What a piece can do shows when the pointer or the focus is on it. */
  .off,
  .corner {
    position: absolute;
    z-index: 1;
    opacity: 0;
    transition: opacity var(--motion-ms, 140ms) ease;
  }
  .editing:not(.holding) .slot:is(:hover, :focus-within) > :is(.off, .corner),
  .sizing > .corner {
    opacity: 1;
  }
  .off {
    top: 10px;
    right: 10px;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: var(--r-control);
    background: var(--solid-raised, var(--solid-panel));
    box-shadow: 0 0 0 1px var(--hairline);
  }
  .corner {
    right: 0;
    bottom: 0;
    width: 26px;
    height: 26px;
    cursor: nwse-resize;
    touch-action: none;
  }
  .corner::before {
    position: absolute;
    right: 9px;
    bottom: 9px;
    width: 10px;
    height: 10px;
    border: solid var(--ink);
    border-width: 0 2px 2px 0;
    border-bottom-right-radius: min(5px, var(--r-panel));
    content: "";
  }
  /* Where a finger takes hold of a piece; a mouse can anywhere on it. */
  .grip {
    position: absolute;
    top: 2px;
    right: 40px;
    z-index: 1;
    display: none;
    place-items: center;
    width: 44px;
    height: 44px;
    touch-action: none;
  }
  .grip :global(svg) {
    box-sizing: content-box;
    padding: 4px;
    border-radius: var(--r-control);
    background: var(--solid-raised, var(--solid-panel));
    box-shadow: 0 0 0 1px var(--hairline);
  }
  .finger .grip {
    display: grid;
  }
  .finger.editing .slot > :is(.off, .corner) {
    opacity: 1;
  }
  @media (max-width: 760px) {
    /* In one column nothing stands beside a piece: each is as tall as what it holds. */
    .board {
      grid-auto-rows: auto;
    }
  }
</style>
