<script lang="ts">
  import { onMount, untrack, type Snippet } from "svelte";
  import { Tween } from "svelte/motion";
  import { fade } from "../dither";
  import { still } from "../motion";
  import type { Left } from "./changes.svelte";
  import type { Place } from "./place";
  import { onBand } from "./palette";
  import { ease } from "./zoom";

  /**
   * A thing that opened where it stands: its own field of dots grows until its lines have room, solid under them. What
   * it would cover steps back whole. It grows small again when one presses beside it, on Enter and on Escape.
   */
  let { label, color, place, focus, open = $bindable(false), deletable, wide = 300, changes, children, rest, words, ondelete, onclosed }: {
    /** "Event" or "Task". */
    label: string;
    color: string;
    place: Place;
    /** The keyboard opened it: it goes on in the name. */
    focus: boolean;
    /** More of its lines show. */
    open?: boolean;
    /** Otherwise it can only be read. */
    deletable: boolean;
    /** How wide it grows. */
    wide?: number;
    /** What is under way in it. While that asks something, the question stands in `words`. */
    changes: { readonly asked: object | null; finish: (since: number) => Promise<Left> };
    children: Snippet;
    rest: Snippet;
    /** What stands at its foot between More and Delete. */
    words?: Snippet;
    ondelete: () => void;
    onclosed: () => void;
  } = $props();
  const DOTS = 38;
  let root = $state<HTMLElement>();
  let inner = $state(0);
  let shut = $state(false);
  const start = untrack(() => place.home())!;
  let from = $state.raw(start);
  /** Grown from its own place to the side with room, inside the page and over its foot. */
  const end = $derived.by(() => {
    const { w: across, h: down } = place.page, w = Math.min(wide, across - 16), h = Math.min(inner + 8 + DOTS, down - 18);
    return { x: Math.max(8, from.x + w > across - 16 ? from.x + from.w - w : from.x), y: Math.max(8, Math.min(from.y, down - 10 - h)), w, h };
  });
  const box = new Tween({ ...start, seen: 0 }, { duration: 160, easing: ease });
  $effect(() => {
    void box.set(shut ? { ...from, seen: 0 } : { ...end, solid: end.h - DOTS, seen: 1 }, still() ? { duration: 0 } : undefined);
  });
  // A thing that was changed stands elsewhere: it is there that it grows small again.
  $effect(() => { from = place.home() ?? from; });
  $effect(() => (shut ? undefined : place.clear(end)));
  onMount(() => {
    if (focus) focusField();
    else root!.focus({ preventScroll: true });
  });
  export function focusField() {
    const name = root!.querySelector(".big") as HTMLTextAreaElement;
    name.focus({ preventScroll: true });
    name.setSelectionRange(name.value.length, name.value.length);
  }
  let closing: Promise<boolean> | null = null;
  /** It was left while it asked: the answer closes it. */
  let leaving = false;
  /** Runs once it stands small again. */
  let small: (() => void) | undefined;
  $effect(() => { if (shut && box.current.seen === 0) small?.(); });
  $effect(() => {
    if (changes.asked) root!.querySelector<HTMLElement>(".words button")?.focus({ preventScroll: true });
    else if (leaving) untrack(() => void close(performance.now()));
  });
  /** Keeps what is still being written and grows small, on a press or a key at `since`. False when it stays, for an answer or for what could not be saved. */
  export const close = (since: number) => (closing ??= leave(since).finally(() => (closing = null)));
  const within = () => !!root?.contains(document.activeElement);
  async function leave(since: number): Promise<boolean> {
    leaving = false;
    if (within()) root!.focus({ preventScroll: true });
    const left = await changes.finish(since);
    // Deleted meanwhile.
    if (!root) return true;
    leaving = left === "asked";
    if (left !== "kept") return false;
    const home = place.home();
    if (home) {
      from = home;
      await new Promise<void>((resolve) => { small = resolve; shut = true; });
    }
    // Unless the focus went on to something else already.
    if (within()) place.focus();
    onclosed();
    return true;
  }
  function key(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape" || (event.key === "Enter" && !event.shiftKey && target.matches("input:not([type=checkbox]), textarea:not([data-list])"))) {
      event.preventDefault();
      event.stopPropagation();
      void close(event.timeStamp);
    }
  }
  const shown = $derived(box.current);
</script>

<svelte:window onpointerdown={(event) => {
  const target = event.target as Element;
  // Its lists open over the page, and an answer or an Undo is no press beside it.
  if (!root?.contains(target) && !target.closest("dialog, .toasts")) void close(event.timeStamp);
}} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (its lines take the keys; it only closes) -->
<div class="grown" role="dialog" aria-label={label} tabindex="-1" bind:this={root} onkeydown={key} style:--on={onBand(color)} style:--tone={color}
  style:left={`${Math.round(shown.x)}px`} style:top={`${Math.round(shown.y)}px`} style:width={`${Math.round(shown.w)}px`} style:height={`${Math.round(shown.h)}px`}
  style:background={`${fade(shown.h, shown.solid, color).css}, var(--canvas)`}>
  <div class="lines" style:opacity={Math.max(0, shown.seen * 2 - 1)} style:width={`${end.w}px`} style:height={`${end.h - DOTS}px`}>
    <div class="all" bind:offsetHeight={inner}>
      {@render children()}
      {#if open}<div class="rest">{@render rest()}</div>{/if}
      <!-- A press here does not leave the line one is in. -->
      <div class="words" role="presentation" onmousedown={(event) => event.preventDefault()}>
        {#if changes.asked}{@render words?.()}
        {:else}
          <button type="button" aria-expanded={open} onclick={() => (open = !open)}>{open ? "Less" : "More"}</button>
          {@render words?.()}
          {#if deletable}<button type="button" class="delete" onclick={ondelete}>Delete</button>{:else}<span class="delete">Read only</span>{/if}
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  /* Over what the app gives every dialog: this is a band of dots, not a card. */
  :global(:root:root:root:root body) .grown {
    /* What is empty, what names a line, what can be done: the words' ink, thinner. */
    --quiet: color-mix(in srgb, var(--on) 66%, var(--tone));
    --caption: 84px;
    position: absolute;
    z-index: 9;
    padding: 0;
    border: 0;
    border-radius: 0;
    overflow: hidden;
    backdrop-filter: none;
    /* Nothing touches it. */
    box-shadow: 0 0 0 4px var(--canvas);
    color: var(--on);
    font-size: 14px;
    line-height: 24px;
  }
  .grown:focus {
    outline: none;
  }
  .lines {
    overflow: hidden auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  .all {
    padding: 12px 14px 0;
  }
  .words {
    display: flex;
    gap: 14px;
    height: 24px;
  }
  .words :global(button),
  .words span {
    padding: 0;
    background: none;
    color: var(--quiet);
    font: 400 14px / 24px var(--font-ui);
    white-space: nowrap;
  }
  .words :global(button:is(:hover, :focus-visible)) {
    color: var(--on);
  }
  .words :global(button:focus-visible) {
    outline: 1px solid var(--on);
    outline-offset: 2px;
  }
  .delete {
    margin-left: auto;
  }

  /* More: a line for each, named at its left, its choices as words. */
  .rest {
    padding: 4px 0;
  }
  .rest :global(.row),
  .rest :global(.field) {
    display: grid;
    grid-template-columns: var(--caption) minmax(0, 1fr);
    align-items: start;
    gap: 0;
    color: var(--quiet);
    font-size: 14px;
    line-height: 24px;
  }
  .rest :global(.select-trigger) {
    width: 100%;
    min-width: 0;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    color: var(--on);
    font-size: 14px;
  }
  .rest :global(.select-trigger:hover:not(:disabled)) {
    box-shadow: 0 1px 0 var(--quiet);
  }
  .rest :global(.select-trigger:disabled) {
    opacity: 1;
  }
  .rest :global(.select-trigger .chev) {
    border-color: var(--quiet);
  }
  .rest :global(.swatch) {
    width: 24px;
    height: 24px;
    /* A colour stands on the page's own ground, or it would not show on itself. */
    background: var(--canvas);
    border-radius: 0;
  }
  .rest :global(.swatch[aria-checked="true"]) {
    box-shadow: inset 0 0 0 2px var(--on), inset 0 0 0 3px var(--canvas);
  }
  .rest :global(a) {
    color: var(--on);
  }
</style>
