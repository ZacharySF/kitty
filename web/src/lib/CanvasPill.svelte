<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  import Popover from "./ui/Popover.svelte";

  /**
   * The one tool bar docked at the bottom of a canvas stage. The
   * Notes canvas and the mind-map editor both use it; only the tools inside differ.
   * Children are the tools (`.pill-btn`, `.pill-word`, `.pill-rule`); `more` fills the
   * ⋯ popover, always the last control. The bottom edge is a handle that collapses
   * the pill to a small tab, remembered under `storageKey`.
   */
  let {
    label,
    id,
    storageKey,
    moreLabel = "More tools",
    menuLabel = moreLabel,
    stageHeight,
    disabled = false,
    children,
    more,
  }: {
    /** The toolbar's accessible name ("Drawing tools", "Map tools"). */
    label: string;
    /** The toolbar's id, for the handle's aria-controls. */
    id: string;
    storageKey: string;
    moreLabel?: string;
    menuLabel?: string;
    /** The stage height in px, bounding the ⋯ panel. */
    stageHeight?: number;
    disabled?: boolean;
    children: Snippet;
    more?: Snippet<[() => void]>;
  } = $props();

  function stored() {
    try { return localStorage.getItem(storageKey) === "collapsed"; } catch { return false; /* Open by default. */ }
  }
  let collapsed = $state(stored());
  let moreOpen = $state(false);
  let popover = $state<{ close: (refocus?: boolean) => void }>();

  function toggle() {
    collapsed = !collapsed;
    try { localStorage.setItem(storageKey, collapsed ? "collapsed" : "open"); } catch { /* The pill still toggles. */ }
  }
  const close = () => popover?.close(true);
</script>

<div class="canvas-pill" style:--stage-height={stageHeight ? `${stageHeight}px` : undefined}>
  {#if !collapsed}
    <div {id} class="pill-bar" role="toolbar" aria-label={label}>
      {@render children()}
      {#if more}
        <Popover bind:this={popover} bind:open={moreOpen} label={menuLabel} placement="top-end" focus="first" class="pill-menu">
          {#snippet trigger(props)}
            <button class="pill-btn" aria-label={moreLabel} title={moreLabel} {disabled} {...props}><Icon name="more" size={18} /></button>
          {/snippet}
          {@render more(close)}
        </Popover>
      {/if}
    </div>
  {/if}
  <button class="pill-handle" aria-label={collapsed ? `Show ${label.toLowerCase()}` : `Hide ${label.toLowerCase()}`} aria-expanded={!collapsed}
    aria-controls={collapsed ? undefined : id} title={collapsed ? `Show ${label.toLowerCase()}` : `Hide ${label.toLowerCase()}`} onclick={toggle}><span aria-hidden="true"></span></button>
</div>

<style>
  /* Docked at the bottom centre of a positioned stage. */
  .canvas-pill {
    position: absolute;
    bottom: 0;
    left: 50%;
    z-index: 3;
    display: flex;
    flex-direction: column;
    align-items: center;
    /* Not the half-width a left: 50% box would shrink to. */
    width: max-content;
    max-width: calc(100% - 24px);
    transform: translateX(-50%);
  }
  .pill-bar {
    display: flex;
    align-items: center;
    gap: 2px;
    max-width: 100%;
    padding: 4px;
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
    background: var(--solid-panel);
    white-space: nowrap;
    animation: pill-rise var(--motion-ms, 160ms) ease-out;
  }
  @keyframes pill-rise { from { opacity: 0; transform: translateY(6px); } }
  .canvas-pill :global(.pill-btn) {
    display: grid;
    flex: none;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border-radius: var(--r-item);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-label) / 1 var(--font-ui);
  }
  .canvas-pill :global(.pill-btn:is(:hover, [aria-expanded="true"]):not(:disabled)) { background: var(--wash); color: var(--ink); }
  .canvas-pill :global(.pill-btn[aria-pressed="true"]) { background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); }
  .canvas-pill :global(.pill-word) { width: auto; padding: 0 10px; }
  .canvas-pill :global(.pill-rule) { flex: none; width: 1px; height: 18px; margin: 0 5px; background: var(--hairline); }
  /* Phones: the bar wraps onto a second row instead of running off the screen. */
  @media (max-width: 560px) {
    .pill-bar { flex-wrap: wrap; justify-content: center; }
    .canvas-pill :global(.pill-rule) { display: none; }
  }
  .pill-handle { display: grid; place-items: center; width: 64px; height: 14px; padding: 0; background: none; }
  .pill-handle[aria-expanded="false"] { height: 18px; border: 1px solid var(--hairline); border-bottom: 0; border-radius: var(--r-item) var(--r-item) 0 0; background: var(--solid-panel); }
  .pill-handle span { width: 32px; height: 2px; background: var(--subtle); }
  .pill-handle:is(:hover, :focus-visible) span { background: var(--accent); }

  /* The ⋯ panel renders in the top layer; its content comes from the host. */
  :global(:root body .kitty-popover.pill-menu) {
    display: grid;
    gap: 6px;
    width: 264px;
    max-height: min(calc(var(--stage-height, 520px) - 72px), calc(100dvh - 16px));
    padding: 10px;
    white-space: normal;
  }
  :global(.pill-menu .eyebrow) { margin: 6px 8px 0; }
  :global(.pill-menu .pill-menu-tools) { display: grid; grid-template-columns: 1fr 1fr; gap: 1px; }
  :global(.pill-menu .pill-menu-tools button),
  :global(.pill-menu .pill-menu-item) { display: flex; align-items: center; gap: 8px; min-height: var(--control-h); padding: 0 8px; border-radius: var(--r-item); background: none; color: var(--ink); font: 400 var(--fs-control) / 1.3 var(--font-ui); text-align: left; cursor: pointer; }
  :global(.pill-menu .pill-menu-tools button:is(:hover, [aria-pressed="true"]):not(:disabled)),
  :global(.pill-menu .pill-menu-item:is(:hover, [aria-pressed="true"]):not(:disabled)) { background: var(--wash); }
  :global(.pill-menu .pill-menu-item:disabled) { opacity: 0.45; cursor: not-allowed; }
  :global(.pill-menu .pill-menu-row) { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 0 8px; }
  :global(.pill-menu .pill-range) { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: var(--control-h); padding: 0 8px; font-size: var(--fs-control); }
  :global(.pill-menu .pill-range span) { display: flex; align-items: center; gap: 6px; }
  :global(.pill-menu .pill-range input[type="range"]) { width: 104px; padding: 0; }
  :global(.pill-menu .pill-range input[type="number"]) { width: 64px; }
  :global(.pill-menu output) { min-width: 22px; color: var(--muted); font-size: var(--fs-label); font-variant-numeric: tabular-nums; text-align: right; }
</style>
