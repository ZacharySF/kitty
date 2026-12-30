<script lang="ts">
  import CanvasPill from "../CanvasPill.svelte";
  import Icon from "../Icon.svelte";
  import { still } from "../motion";
  import type { OverflowItem } from "../ui/OverflowMenu.svelte";
  import type { CalendarView } from "./views";

  /** The calendar's foot, one row: at the left the line that takes what one writes, in the middle the pill. */
  let { id, text = $bindable(), active, reading, view, height, menu, onsay, onleave, onview, onstep, ontoday }: {
    id: string;
    text: string;
    /** The page is on screen: the examples turn. */
    active: boolean;
    /** What the line understood, while that cannot be seen on the page. */
    reading: string;
    /** The view on screen; null on All tasks and on Import and sync. */
    view: CalendarView | null;
    height: number;
    menu: OverflowItem[];
    /** Enter. */
    onsay: () => void;
    /** Escape, or the empty line lost the focus. */
    onleave: () => void;
    onview: (view: CalendarView) => void;
    onstep: (by: 1 | -1) => void;
    ontoday: () => void;
  } = $props();
  const VIEWS = [["day", "Day"], ["week", "Week"], ["month", "Month"]] as const;
  /** What can be written stands there by turns, until one writes. */
  const EXAMPLES = ["physics lab wed 8", "march", "month"];
  let example = $state(0);
  let turning = $state(false);
  let field = $state<HTMLInputElement>();
  let writing = $state(false);
  export const focus = () => field?.focus({ preventScroll: true });
  export const blur = () => field?.blur();
  $effect(() => {
    if (text || writing || !active || still()) return;
    let turn: ReturnType<typeof setTimeout>;
    const every = setInterval(() => {
      turning = true;
      turn = setTimeout(() => {
        example = (example + 1) % EXAMPLES.length;
        turning = false;
      }, 450);
    }, 4500);
    return () => { clearInterval(every); clearTimeout(turn); turning = false; };
  });
  function key(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      text = "";
      onleave();
      field?.blur();
    }
    // Nothing to move the caret in: the arrows step in time as they do on the page.
    else if (!text && (event.key === "ArrowLeft" || event.key === "ArrowRight") && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      onstep(event.key === "ArrowLeft" ? -1 : 1);
    }
  }
</script>

<div class="foot">
  <form class="line" autocomplete="off" onsubmit={(event) => { event.preventDefault(); onsay(); }}>
    <span aria-hidden="true">›</span>
    <input bind:this={field} bind:value={text} class:turning spellcheck="false" enterkeyhint="done" aria-label="Write what you want" placeholder={EXAMPLES[example]}
      onfocus={() => (writing = true)} onblur={() => { writing = false; if (!text) onleave(); }} onkeydown={key} />
    <output aria-live="polite">{reading}</output>
  </form>
  <CanvasPill label="Calendar tools" {id} storageKey="kitty.calendar.pill" moreLabel="More" stageHeight={height}>
    {#each VIEWS as [one, label] (one)}
      <button type="button" class="pill-btn" aria-label={label} title={label} aria-pressed={view === one} onclick={() => onview(one)}><Icon name={`view-${one}`} size={17} /></button>
    {/each}
    <span class="pill-rule" aria-hidden="true"></span>
    <button type="button" class="pill-btn" aria-label="Back" title="Back · ←" onclick={() => onstep(-1)}><Icon name="chevron-left" size={17} /></button>
    <button type="button" class="pill-btn" aria-label="Today" title="Today" onclick={ontoday}><Icon name="view-today" size={17} /></button>
    <button type="button" class="pill-btn" aria-label="On" title="On · →" onclick={() => onstep(1)}><Icon name="chevron-right" size={17} /></button>
    <span class="pill-rule" aria-hidden="true"></span>
    {#snippet more(close)}
      {#each menu as item, index (index)}
        {#if "separator" in item}<hr />
        {:else}<button type="button" class="pill-menu-item" disabled={item.disabled} onclick={() => { close(); item.onselect(); }}>{item.label}{#if item.kbd}<kbd>{item.kbd}</kbd>{/if}</button>{/if}
      {/each}
    {/snippet}
  </CanvasPill>
</div>

<style>
  .foot {
    position: absolute;
    inset: auto 0 0;
    z-index: 6;
    height: 50px;
    pointer-events: none;
  }
  .foot > :global(*) {
    pointer-events: auto;
  }
  .line {
    position: absolute;
    left: var(--pad);
    top: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    /* As far as the pill. */
    width: calc(50% - var(--pad) - 172px);
    height: 38px;
    font-size: 17px;
  }
  .line > span {
    color: var(--subtle);
    font-size: 22px;
    line-height: 22px;
    transform: translateY(-2px);
  }
  :global(:root:root body) .line input {
    flex: 1;
    min-width: 0;
    height: 34px;
    padding: 0;
    border: 0;
    border-radius: 0;
    outline: 0;
    background: none;
    box-shadow: none;
    color: var(--ink);
    font: 400 17px / 1.3 var(--font-ui);
    caret-color: var(--ink);
  }
  .line input::placeholder {
    transition: opacity 0.4s;
  }
  .line .turning::placeholder {
    opacity: 0;
  }
  output {
    flex: none;
    color: var(--subtle);
    font-size: 13px;
    white-space: nowrap;
  }
  /* The pill as drawn: a hand lower than the canvas's, its buttons a little wider. */
  .foot :global(.pill-bar) {
    gap: 0;
    padding: 1px 3px;
  }
  .foot :global(.pill-btn) {
    width: 32px;
    height: 26px;
    border-radius: min(6px, var(--r-panel));
  }
  .foot :global(.pill-btn[aria-pressed="true"]) {
    background: color-mix(in srgb, var(--ink) 20%, var(--solid-panel));
    color: var(--ink);
  }
  .foot :global(.pill-rule) {
    height: 14px;
    margin: 0 7px;
  }
  .foot :global(.pill-handle),
  .foot :global(.pill-handle[aria-expanded="false"]) {
    width: 90px;
    height: 16px;
    padding-top: 6px;
    border: 0;
    background: none;
  }
  .foot :global(.pill-handle span) {
    width: 26px;
  }
  .foot :global(.pill-handle:is(:hover, :focus-visible) span) {
    background: var(--ink);
  }
  kbd {
    margin-left: auto;
    padding: 0;
    border: 0;
    background: none;
    color: var(--subtle);
    font: 400 var(--fs-label) / 1 var(--font-ui);
  }
  hr {
    height: 1px;
    margin: 2px 8px;
    border: 0;
    background: var(--hairline);
  }
  /* Too narrow for both side by side: the line stands over the pill. */
  @container calendar (max-width: 620px) {
    .foot {
      height: 90px;
    }
    .line {
      width: calc(100% - 2 * var(--pad));
    }
  }
</style>
