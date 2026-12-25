<script lang="ts">
  import { flip } from "svelte/animate";
  import { prefersReducedMotion } from "./appearance";
  import BriefChip from "./goals/BriefChip.svelte";
  import { CARD_VIEWS } from "./home/cards";
  import { CARDS, MAX_MODES, MODE_NAME_MAX, addMode, modeName, moveCard, removeMode, shownCards } from "./home/modes";
  import { homeModes, saveModes, useMode } from "./home/modes.svelte";
  import Icon from "./Icon.svelte";
  import { activeModules } from "./modules.svelte";
  import { beginDrag } from "./pointerDrag";
  import RikaInput from "./rika/RikaInput.svelte";
  import { rika } from "./rika/session.svelte";
  import { standsForRika } from "./rika/standIn.svelte";
  import type { AnyView } from "./workspace";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /**
   * Home: one question with Rika's field under it, then the cards of the mode you are in (home/modes.ts), all one
   * size. Asking opens her page. Edit (Ctrl + Shift + Space) lets you drag cards into another order, take them off or
   * add them, and name, add or remove modes; every change is saved as it is made.
   */
  let { revision, onview, onopenjob }: { revision: number; onview: (view: AnyView) => void; onopenjob: (id: number) => void } = $props();
  const pane = useWorkspaceContext();
  let field = $state<RikaInput>();
  let editing = $state(false);
  let grid = $state<HTMLElement>();
  let dragged = $state<string | null>(null);
  let newName = $state("");

  const modes = $derived(homeModes());
  const mode = $derived(modes.mode);
  const cards = $derived(shownCards(mode.cards, activeModules.enabled));
  const spare = $derived(shownCards(CARDS.map((card) => card.id), activeModules.enabled).filter((card) => !mode.cards.includes(card.id)));
  const waiting = $derived(rika.pending.length + rika.pendingPlans.length);
  standsForRika({ active: () => pane.active, focus: () => field?.focus() });

  export function focusSearch() { field?.focus(); }
  export function edit() { editing = !editing; }

  const setCards = (next: string[]) => void saveModes(modes.list.map((item) => (item.id === mode.id ? { ...item, cards: next } : item)));
  function drag(event: PointerEvent, id: string) {
    const on = event.target as Element;
    // A finger scrolls the page from anywhere but the card's handle.
    if (!editing || on.closest("button") || (event.pointerType === "touch" && !on.closest(".grip"))) return;
    event.preventDefault();
    const order = mode.cards;
    const page = grid?.closest<HTMLElement>(".page-body");
    let at = { x: event.clientX, y: event.clientY }, frame = 0;
    // The card under the pointer makes room as it passes: the order on screen is the order that is saved.
    const arrange = (x: number, y: number) => {
      const over = placeAt(x, y);
      if (over && over !== id) setCards(moveCard(mode.cards, id, mode.cards.indexOf(over) > mode.cards.indexOf(id) ? mode.cards[mode.cards.indexOf(over) + 1] ?? null : over));
    };
    /** Held near the page's top or bottom edge, the card takes the page along. */
    const roll = () => {
      frame = requestAnimationFrame(roll);
      const box = page?.getBoundingClientRect();
      const pull = !box ? 0 : at.y < box.top + 60 ? -1 : at.y > box.bottom - 60 ? 1 : 0;
      if (!pull) return;
      page!.scrollTop += pull * 9;
      arrange(at.x, at.y);
    };
    beginDrag(event, {
      start: () => { dragged = id; roll(); },
      move: (x, y) => { at = { x, y }; arrange(x, y); },
      drop: (_zone, x, y) => { cancelAnimationFrame(frame); arrange(x, y); dragged = null; },
      cancel: () => { cancelAnimationFrame(frame); dragged = null; setCards(order); },
    });
  }
  /** The card whose place is under the pointer: a card still sliding there already counts, so a quick drag lands right. */
  function placeAt(x: number, y: number): string | null {
    if (!grid) return null;
    const box = grid.getBoundingClientRect();
    const slots = [...grid.querySelectorAll<HTMLElement>("[data-card]")];
    return slots.find((slot) => {
      const left = x - box.left - slot.offsetLeft, top = y - box.top - slot.offsetTop;
      return left >= 0 && top >= 0 && left < slot.offsetWidth && top < slot.offsetHeight;
    })?.dataset.card ?? null;
  }
  /** The arrow keys move the focused card, for hands on the keyboard. */
  function nudge(event: KeyboardEvent, id: string) {
    const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : 0;
    if (!editing || !step || event.target !== event.currentTarget) return;
    event.preventDefault();
    const at = cards.findIndex((card) => card.id === id) + step;
    if (at < 0 || at >= cards.length) return;
    setCards(moveCard(mode.cards, id, step < 0 ? cards[at].id : cards[at + 1]?.id ?? null));
  }
  function rename(name: string) {
    const label = modeName(name);
    if (label) void saveModes(modes.list.map((item) => (item.id === mode.id ? { ...item, name: label } : item)));
  }
  function create(event: SubmitEvent) {
    event.preventDefault();
    const next = addMode(modes.list, newName, mode.cards);
    if (next === modes.list) return;
    newName = "";
    void saveModes(next, next[next.length - 1].id);
  }
  function drop() {
    const next = removeMode(modes.list, mode.id);
    void saveModes(next, next[0].id);
  }
</script>

<svelte:window onkeydown={(event) => { if (editing && pane.active && event.key === "Escape" && !event.defaultPrevented && !dragged) editing = false; }} />

<div class="home" class:editing>
  <section class="ask">
    <h1>What do you want to do?</h1>
    <RikaInput bind:this={field} large onsent={() => onview("rika")} />
    <div class="notes">
      {#if waiting}<button type="button" class="button" onclick={() => onview("rika")}>Rika is waiting for you</button>{/if}
      <BriefChip />
    </div>
  </section>

  <section class="board" aria-label={`${mode.name} home`}>
    <div class="bar">
      <nav aria-label="Modes">
        {#each modes.list as item (item.id)}
          <button type="button" class="mode choice" aria-current={item.id === mode.id ? "true" : undefined} title="Ctrl + Shift + M" onclick={() => void useMode(item.id)}>{item.name}</button>
        {/each}
      </nav>
      <button type="button" class="icon-button" aria-pressed={editing} aria-label={editing ? "Done editing" : "Edit home"} title={editing ? "Done" : "Edit · Ctrl Shift Space"} onclick={edit}><Icon name={editing ? "check" : "customise"} size={17} /></button>
    </div>
    {#if editing}
      <div class="shelf" role="group" aria-label="Edit home">
        <input value={mode.name} maxlength={MODE_NAME_MAX} aria-label="This mode's name" onchange={(event) => rename(event.currentTarget.value)} />
        {#if modes.list.length > 1}<button type="button" class="button" onclick={drop}>Remove mode</button>{/if}
        {#if modes.list.length < MAX_MODES}<form onsubmit={create}><input bind:value={newName} maxlength={MODE_NAME_MAX} placeholder="New mode" aria-label="New mode" /></form>{/if}
        <span class="grow"></span>
        {#each spare as card (card.id)}<button type="button" class="button" onclick={() => setCards([...mode.cards, card.id])}><Icon name="plus" size={14} />{card.label}</button>{/each}
      </div>
    {/if}
    <div class="cards" bind:this={grid}>
      {#each cards as card (card.id)}
        {@const View = CARD_VIEWS[card.id]}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
        <div class="slot" class:dragged={dragged === card.id} data-card={card.id} role={editing ? "group" : undefined}
          tabindex={editing ? 0 : undefined} aria-label={editing ? `${card.label}. Arrow keys move it.` : undefined}
          animate:flip={{ duration: prefersReducedMotion() ? 0 : 200 }} onpointerdown={(event) => drag(event, card.id)} onkeydown={(event) => nudge(event, card.id)}>
          <div class="hold" inert={editing}><View {card} {revision} {onview} {onopenjob} /></div>
          {#if editing}<span class="grip" aria-hidden="true"><Icon name="grip" size={18} /></span><button type="button" class="off" aria-label={`Take ${card.label} off home`} title="Take off" onclick={() => setCards(mode.cards.filter((id) => id !== card.id))}><Icon name="close" size={15} /></button>{/if}
        </div>
      {/each}
    </div>
  </section>
</div>

<style>
  .home {
    max-width: 1180px;
    margin-inline: auto;
    padding: 0 16px 48px;
  }
  .ask {
    display: grid;
    justify-items: center;
    gap: 26px;
    padding-block: 9vh 5vh;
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
  .bar,
  .bar nav,
  .shelf {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .bar {
    justify-content: space-between;
    padding-bottom: 6px;
  }
  .mode {
    height: 32px;
    padding: 0 11px;
    border-radius: var(--r-control);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  .mode:is(:hover, [aria-current="true"]) {
    color: var(--ink);
  }
  .shelf {
    flex-wrap: wrap;
    gap: 8px;
    padding-bottom: 12px;
  }
  .shelf input {
    width: 150px;
  }
  .grow {
    flex: 1;
  }
  /* Equal cards, every row as tall as its tallest. */
  .cards {
    position: relative;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(310px, 100%), 1fr));
    grid-auto-rows: 1fr;
    gap: var(--gap);
  }
  .slot {
    position: relative;
    min-width: 0;
    border-radius: var(--r-panel);
  }
  .hold,
  .hold > :global(*) {
    height: 100%;
  }
  .editing .slot {
    outline: 1px dashed color-mix(in srgb, var(--ink) 30%, transparent);
    outline-offset: -1px;
    cursor: grab;
    user-select: none;
  }
  .editing .slot:focus-visible {
    outline: 2px solid var(--accent);
  }
  .editing .hold {
    opacity: 0.75;
  }
  .slot.dragged {
    z-index: 2;
    outline: 2px solid var(--accent);
    cursor: grabbing;
  }
  /* Where a finger takes hold of a card; a mouse can anywhere on it. */
  .grip {
    position: absolute;
    top: 0;
    right: 40px;
    z-index: 1;
    display: none;
    place-items: center;
    width: 44px;
    height: 44px;
    color: var(--muted);
    touch-action: none;
  }
  @media (any-pointer: coarse) {
    .grip {
      display: grid;
    }
  }
  .off {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: var(--r-control);
    background: var(--solid-raised);
    box-shadow: 0 0 0 1px var(--hairline);
  }
  @media (max-width: 760px) {
    .home {
      padding-inline: 6px;
    }
    /* In one column nothing stands beside a card: each is as tall as what it holds. */
    .cards {
      grid-auto-rows: auto;
    }
    .ask {
      gap: 18px;
      padding-block: 5vh 3vh;
    }
  }
</style>
