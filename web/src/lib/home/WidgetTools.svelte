<script lang="ts">
  import { tick } from "svelte";
  import Icon from "../Icon.svelte";
  import Popover from "../ui/Popover.svelte";
  import type { WidgetLook } from "./looks/types";
  import { TONES } from "./tones";

  /**
   * A widget's controls in home's edit mode: its handle (drag it, or the arrow keys; Shift +
   * arrows resize), its Style (the Widget looks module: one of its looks, shown at once), its
   * colour, half or full width, and Remove. The handle's own keys and pointer stay Home's
   * (`onhandlekey`, `onhandledown`).
   */
  let { id, title, tone, half, looks = [], look = "", onhandlekey, onhandledown, ontone, onwidth, onlook, onremove }: {
    id: string;
    title: string;
    /** The widget's tone id, or "" for none. */
    tone: string;
    half: boolean;
    /** The widget's looks while the module is on (none: no Style), its default first; `look` is the one drawn. */
    looks?: readonly WidgetLook[];
    look?: string;
    onhandlekey: (event: KeyboardEvent) => void;
    onhandledown: (event: PointerEvent) => void;
    ontone: (tone: string) => void;
    onwidth: (half: boolean) => void;
    onlook?: (look: string) => void;
    onremove: () => void;
  } = $props();

  let colours = $state(false);
  let popover = $state<{ close: (refocus?: boolean) => void }>();
  let styling = $state(false);
  let styleList = $state<HTMLElement>();
  /** The Style list is one radio group: the arrow keys (Home, End) move through the looks and draw each at once. */
  function roam(event: KeyboardEvent) {
    const at = looks.findIndex((item) => item.id === look);
    const to = event.key === "ArrowDown" || event.key === "ArrowRight" ? at + 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? at - 1
      : event.key === "Home" ? 0 : event.key === "End" ? looks.length - 1 : null;
    if (to === null) return;
    event.preventDefault();
    const next = looks[(to + looks.length) % looks.length];
    onlook?.(next.id);
    void tick().then(() => styleList?.querySelector<HTMLElement>(`[data-look="${next.id}"]`)?.focus());
  }
</script>

<div class="widget-tools" role="toolbar" aria-label={`${title} options`}>
  <button type="button" class="handle" data-handle={id} aria-label={`Move ${title}: drag, or use the arrow keys; Shift + arrows resize`}
    onkeydown={onhandlekey} onpointerdown={onhandledown}>
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3.5h.01M5 8h.01M5 12.5h.01M11 3.5h.01M11 8h.01M11 12.5h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
  </button>
  <span class="actions">
    {#if looks.length > 1}
      <Popover bind:open={styling} label={`${title} style`} placement="bottom-end">
        {#snippet trigger(props)}
          <button type="button" class="tool" aria-label="Style" title="Style" {...props}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
              <rect x="2" y="2" width="5.5" height="7" rx="1.5" /><rect x="9.5" y="2" width="4.5" height="4" rx="1.5" /><rect x="2" y="11" width="5.5" height="3" rx="1.2" /><rect x="9.5" y="8" width="4.5" height="6" rx="1.5" />
            </svg>
          </button>
        {/snippet}
        <div class="looks" role="radiogroup" aria-label={`${title} style`} tabindex="-1" bind:this={styleList} onkeydown={roam}>
          {#each looks as item, index (item.id)}
            <button type="button" class="look" role="radio" data-look={item.id} aria-checked={item.id === look} tabindex={item.id === look ? 0 : -1}
              data-autofocus={item.id === look ? "" : undefined} onclick={() => onlook?.(item.id)}>
              <span class="look-mark" aria-hidden="true"></span><span class="look-name">{item.label}</span>{#if index === 0}<span class="look-default">Default</span>{/if}
            </button>
          {/each}
        </div>
      </Popover>
    {/if}
    <Popover bind:this={popover} bind:open={colours} label={`${title} colour`} placement="bottom-end">
      {#snippet trigger(props)}
        <button type="button" class="tool" aria-label="Colour" title="Colour" {...props}>
          <span class="dot" class:none={!tone} style:--tone={TONES.find((item) => item.id === tone)?.color ?? null}></span>
        </button>
      {/snippet}
      <div class="tone-row">
        {#each [{ id: "", label: "None", color: "" }, ...TONES] as item (item.id)}
          <button type="button" class="tone-swatch" class:none={!item.id} aria-label={item.label} title={item.label} aria-pressed={tone === item.id}
            style:--tone={item.color || null} onclick={() => { ontone(item.id); popover?.close(true); }}></button>
        {/each}
      </div>
    </Popover>
    <button type="button" class="tool" aria-label={half ? "Full width" : "Half width"} title={half ? "Full width" : "Half width"} onclick={() => onwidth(!half)}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
        {#if half}<rect x="2" y="4" width="12" height="8" rx="2" />{:else}<rect x="2" y="4" width="5.5" height="8" rx="2" /><rect x="8.5" y="4" width="5.5" height="8" rx="2" stroke-dasharray="2 2" />{/if}
      </svg>
    </button>
    <button type="button" class="tool" aria-label={`Remove ${title}`} title="Remove" onclick={onremove}><Icon name="close" size={15} /></button>
  </span>
</div>

<style>
  .widget-tools {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 8px;
  }
  .actions {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--hairline);
    border-radius: 999px;
    background: var(--surface-raised);
  }
  .handle,
  .tool {
    display: grid;
    place-items: center;
    width: var(--control-h, 28px);
    height: var(--control-h, 28px);
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--muted);
  }
  .handle {
    margin-left: -4px;
    cursor: grab;
    touch-action: none;
  }
  .tool {
    width: 26px;
    height: 26px;
    cursor: pointer;
  }
  .handle:hover,
  .handle:focus-visible,
  .tool:hover,
  .tool:focus-visible,
  .tool[aria-expanded="true"] {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 9%, transparent);
  }
  .dot {
    width: 12px;
    height: 12px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--tone) 70%, var(--solid-void, #000));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 20%, transparent);
  }
  .dot.none {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 45%, transparent);
  }
  .tone-row {
    display: flex;
    gap: 8px;
    padding: 6px;
  }
  /* Style: one row per look, the drawn one marked with a filled round. */
  .looks {
    display: grid;
    min-width: 200px;
    padding: 4px;
    outline: none;
  }
  :global(:root body) .look {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: var(--control-h, 28px);
    padding: 4px 10px;
    border: 0;
    border-radius: var(--r-item, 8px);
    background: none;
    color: var(--ink);
    font: 500 var(--fs-control) var(--font-ui);
    text-align: left;
    cursor: pointer;
  }
  :global(:root body) .look:hover {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }
  :global(:root body) .look[aria-checked="true"] {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    font-weight: 600;
  }
  .look-mark {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 999px;
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 45%, transparent);
  }
  .look[aria-checked="true"] .look-mark {
    background: var(--accent);
    box-shadow: none;
  }
  .look-name {
    flex: 1;
  }
  .look-default {
    color: var(--muted);
    font-size: var(--fs-label);
    font-weight: 500;
  }
  /* The swatches: as the bar's, 24px rounds of each tone, the None one an empty ring. */
  :global(:root body) .tone-swatch {
    width: 24px;
    height: 24px;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background:
      linear-gradient(180deg, color-mix(in srgb, var(--ink) 10%, transparent), transparent 55%),
      color-mix(in srgb, var(--tone) 36%, var(--solid-void, #000));
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--ink) 14%, transparent);
    cursor: pointer;
  }
  :global(:root body) .tone-swatch.none {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 40%, transparent);
  }
  :global(:root body) .tone-swatch[aria-pressed="true"] {
    outline: 2px solid var(--ink);
    outline-offset: 3px;
  }
  :global(:root body) .tone-swatch:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
</style>
