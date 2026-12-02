<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  import { countLabel, railDot, type RailGroup, type RailItem } from "./sectionRail";

  /**
   * A section's left rail (Career Q12 C; Plan and Study, section-rails): its pages, the page
   * beside it. `compact` (wide editors and the Resume Workshop, Q14 A) folds it to a 56px strip
   * of icons with count dots; hovering it, tabbing into it or pressing its toggle opens the
   * full rail over the page. A pane too narrow for both folds it the same way. `more` are
   * quieter links under the rail.
   */
  let { label, groups, more = [], current, compact = false, onselect, children }: {
    label: string;
    groups: RailGroup[];
    more?: RailItem[];
    /** The key of the place the page beside the rail is. */
    current: string | null;
    compact?: boolean;
    onselect: (item: RailItem) => void;
    children: Snippet;
  } = $props();

  let width = $state(0);
  /** Open by the toggle, by a mouse resting on it, or by keyboard focus inside it. */
  let pinned = $state(false);
  let hovered = $state(false);
  let keyboard = $state(false);
  let nav: HTMLElement | undefined = $state();
  /** A phone-width pane has no room for a column beside the page: the rail is a row of icons above it. */
  const phone = $derived(width > 0 && width < 600);
  const folded = $derived(compact || phone || (width > 0 && width < 880));
  const open = $derived(folded && !phone && (pinned || hovered || keyboard));
  const menu = $derived(`${pinned ? "Close" : "Open"} the ${label} menu`);

  // The rail opens for keyboard focus and a resting mouse; Escape folds it again.
  $effect(() => {
    if (!nav) return;
    const target = nav;
    const enter = (event: PointerEvent) => { if (event.pointerType === "mouse") hovered = true; };
    const leave = () => { hovered = false; };
    const listeners: [string, EventListener][] = [
      ["focusin", focusin as EventListener], ["focusout", focusout as EventListener], ["keydown", keydown as EventListener],
      ["pointerenter", enter as EventListener], ["pointerleave", leave],
    ];
    for (const [name, listener] of listeners) target.addEventListener(name, listener);
    return () => { for (const [name, listener] of listeners) target.removeEventListener(name, listener); };
  });

  function go(event: MouseEvent, item: RailItem) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    pinned = hovered = keyboard = false;
    onselect(item);
  }
  function focusin(event: FocusEvent) {
    if ((event.target as Element | null)?.matches?.(":focus-visible")) keyboard = true;
  }
  function focusout(event: FocusEvent) {
    if (!nav?.contains(event.relatedTarget as Node | null)) keyboard = false;
  }
  function keydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    event.stopPropagation();
    pinned = hovered = keyboard = false;
  }
  function outside(event: PointerEvent) {
    if (pinned && !nav?.contains(event.target as Node)) pinned = false;
  }
  /** Pins the rail open (hover and focus open it only while they last), or folds it again. */
  function toggle() {
    if (pinned) pinned = hovered = keyboard = false;
    else pinned = true;
  }
</script>

<svelte:window onpointerdown={outside} />

{#snippet place(item: RailItem)}
  {@const dot = railDot(item.count)}
  <a class="place" href={`#${item.view}`} data-place={item.key} aria-current={current === item.key ? "page" : undefined}
    title={folded && !open ? item.label : undefined} onclick={(event) => go(event, item)}>
    <span class="glyph"><Icon name={item.icon} size={17} />{#if dot}<span class="dot" data-kind={dot} aria-hidden="true">{dot === "number" ? countLabel(item.count!.value, true) : ""}</span>{/if}</span>
    <span class="label">{item.label}</span>
    {#if item.count && item.count.value > 0}<span class="count" class:urgent={item.count.urgent}>{countLabel(item.count.value)}</span>{/if}
  </a>
{/snippet}

<div class="section-shell" class:folded class:phone bind:clientWidth={width}>
  <div class="rail-slot">
    <nav class="section-rail" class:strip={folded && !open} aria-label={label} data-open={open} bind:this={nav}>
      {#if folded && !phone}
        <button type="button" class="toggle" aria-expanded={open} aria-label={menu} title={menu} onclick={toggle}>
          <Icon name={pinned ? "collapse" : "expand"} size={15} />
        </button>
      {/if}
      {#each groups as group (group.label)}
        <div class="group">
          {#if group.label}<span class="group-label">{group.label}</span>{/if}
          {#each group.places as item (item.key)}{@render place(item)}{/each}
        </div>
      {/each}
      {#if more.length}
        <div class="more" role="group" aria-label={`More ${label} pages`}>
          {#each more as item (item.key)}
            <a href={`#${item.view}`} data-place={item.key} aria-current={current === item.key ? "page" : undefined}
              onclick={(event) => go(event, item)}>{item.label}{#if item.count && item.count.value > 0}<span class="count" class:urgent={item.count.urgent}>{countLabel(item.count.value)}</span>{/if}</a>
          {/each}
        </div>
      {/if}
    </nav>
  </div>
  <div class="section-page">{@render children()}</div>
</div>

<style>
  .section-shell {
    display: grid;
    grid-template-columns: 214px minmax(0, 1fr);
    gap: 22px;
    align-items: start;
  }
  .section-shell.folded {
    grid-template-columns: 56px minmax(0, 1fr);
    gap: 14px;
  }
  .section-page {
    min-width: 0;
  }
  /* A page that fills the window (the calendar marks its root data-fills-window) takes the
     pane's whole height beside the rail and scrolls inside itself. */
  .section-shell:has(> .section-page > :global([data-fills-window])) {
    flex: 1 1 auto;
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
  }
  .section-shell.phone:has(> .section-page > :global([data-fills-window])) {
    grid-template-rows: auto minmax(0, 1fr);
  }
  .section-shell:has(> .section-page > :global([data-fills-window])) > .section-page {
    display: flex;
    flex-direction: column;
    align-self: stretch;
    min-height: 0;
  }
  /* The rail and such a page are one surface: the theme's solid panel colour from the top bar's
     bottom edge to the window's edges (the page behind never shows), one hairline between them. */
  .section-shell:has(> .section-page > :global([data-fills-window])) {
    gap: 0;
    background: var(--solid-panel, var(--surface));
  }
  .section-shell:not(.phone):has(> .section-page > :global([data-fills-window])) {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .section-shell:has(> .section-page > :global([data-fills-window])) > .rail-slot {
    position: static;
    align-self: stretch;
    min-height: 0;
    margin: 0;
    padding: 16px 12px 12px 16px;
    overflow-y: auto;
    border-right: 1px solid var(--hairline);
    scrollbar-width: thin;
  }
  .section-shell.phone:has(> .section-page > :global([data-fills-window])) > .rail-slot {
    padding: 6px 10px;
    border-right: 0;
    border-bottom: 1px solid var(--hairline);
  }
  .section-shell:has(> .section-page > :global([data-fills-window])) .section-rail {
    max-height: none;
    border: 0;
    border-radius: 0;
    background: transparent;
  }
  /* In panel fullscreen such a page has the window to itself. */
  :global([data-panel-fullscreen]) > .section-shell:has(> .section-page > :global([data-fills-window])) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  :global([data-panel-fullscreen]) > .section-shell:has(> .section-page > :global([data-fills-window])) > .rail-slot {
    display: none;
  }
  .rail-slot {
    position: sticky;
    top: calc(var(--workbench-top, 0px) + 12px);
    z-index: 6;
    margin-top: 14px;
  }
  .section-rail {
    display: grid;
    /* Places shrink to the rail (their labels end in an ellipsis), so it never scrolls sideways. */
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    box-sizing: border-box;
    width: 214px;
    max-height: calc(100dvh - var(--workbench-top, 0px) - 24px);
    overflow-x: hidden;
    overflow-y: auto;
    padding: 2px 0 8px;
    scrollbar-width: thin;
  }
  .group {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1px;
  }
  .group-label {
    padding: 0 10px 4px;
    color: var(--subtle);
    font: 600 var(--fs-label, 11px) / 1.3 var(--font-ui);
  }
  .place {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 34px;
    padding: 0 10px;
    border-radius: var(--r-item, 8px);
    color: var(--muted);
    font: 400 14px/1 var(--font-ui);
    text-decoration: none;
    white-space: nowrap;
  }
  .place:hover {
    background: color-mix(in srgb, var(--ink) 5%, transparent);
    color: var(--ink);
  }
  .place[aria-current="page"] {
    background: var(--wash);
    color: var(--ink);
    font-weight: 500;
    box-shadow: inset 2px 0 var(--accent);
  }
  .section-rail a:focus-visible,
  .toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .glyph {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .count {
    color: var(--subtle);
    font: 500 11.5px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .count.urgent {
    min-width: 20px;
    box-sizing: border-box;
    padding: 4px 6px;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent, var(--canvas));
    text-align: center;
  }
  .dot {
    display: none;
  }
  .more {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    padding: 10px 10px 0;
    border-top: 1px solid var(--hairline, var(--border));
  }
  .more a {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 22px;
    color: var(--subtle);
    font-size: 12px;
    text-decoration: none;
  }
  .more a:hover,
  .more a[aria-current="page"] {
    color: var(--ink);
  }
  .more a[aria-current="page"] {
    text-decoration: underline;
    text-decoration-color: var(--accent);
    text-underline-offset: 3px;
  }
  .more .count.urgent {
    min-width: 16px;
    padding: 2px 5px;
    font-size: 10.5px;
  }
  .toggle {
    display: grid;
    place-items: center;
    width: 38px;
    height: 30px;
    min-height: 0;
    margin: 0 0 0 auto;
    padding: 0;
    border: 0;
    border-radius: var(--r-item, 8px);
    background: transparent;
    color: var(--subtle);
    cursor: pointer;
  }
  .toggle:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }

  /* Q14 A: folded to a strip of icons; the full rail opens over the page, never pushing it. */
  .folded .section-rail {
    width: 56px;
    gap: 6px;
    padding: 8px 9px;
    overflow-x: hidden;
    border: 1px solid var(--hairline, var(--border));
    border-radius: var(--r-panel);
    background: var(--surface);
  }
  .strip .toggle {
    width: 36px;
    margin: 0;
  }
  .strip .group {
    justify-items: center;
  }
  .strip .group + .group {
    padding-top: 6px;
    border-top: 1px solid var(--hairline, var(--border));
  }
  .strip .group-label,
  .strip .count,
  .strip .more {
    display: none;
  }
  .strip .place {
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
  }
  .strip .label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .strip .dot {
    position: absolute;
    top: -6px;
    right: -8px;
    display: block;
    box-shadow: 0 0 0 2px var(--surface);
  }
  .strip .dot[data-kind="dot"] {
    top: -2px;
    right: -3px;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--subtle);
  }
  .strip .dot[data-kind="number"] {
    min-width: 15px;
    height: 15px;
    box-sizing: border-box;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent, var(--canvas));
    font: 650 9.5px/15px var(--font-ui);
    text-align: center;
  }
  .folded .section-rail[data-open="true"] {
    width: 232px;
    padding: 8px;
    border-color: var(--border);
    background: var(--solid-panel, var(--surface-raised));
    box-shadow: var(--overlay-shadow, 0 18px 44px color-mix(in srgb, #000 30%, transparent));
  }
  /* Phone widths: the strip lies above the page as one row, so the page keeps the whole width. */
  .section-shell.phone {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
  .phone .rail-slot {
    position: static;
    margin-top: 8px;
  }
  .phone .section-rail.strip {
    display: flex;
    align-items: center;
    gap: 4px;
    width: auto;
    max-height: none;
    padding: 4px 6px;
    overflow-x: auto;
    overflow-y: hidden;
  }
  .phone .strip .group {
    display: flex;
    gap: 4px;
  }
  .phone .strip .group + .group {
    padding: 0 0 0 6px;
    border-top: 0;
    border-left: 1px solid var(--hairline, var(--border));
  }
</style>
