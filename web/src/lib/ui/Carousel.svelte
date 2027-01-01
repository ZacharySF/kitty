<script lang="ts" generics="T extends { id: string; label: string }">
  import { untrack, type Snippet } from "svelte";

  /**
   * A strip slid across the window to pick one of a few looks from: the centred one large, the rest smaller and dimmer.
   * ← and → step, as does the chord that opened it; Enter or a click picks, Escape or a press beside the strip closes.
   */
  let { items, start, label, chord, card, tool, onstep, onpick, ondelete, onclose }: {
    items: readonly T[];
    /** The one centred at first. */
    start: number;
    label: string;
    /** How the chord that opened the strip steps: 1 or -1, and 0 for any other key. */
    chord: (event: KeyboardEvent) => number;
    card: Snippet<[T]>;
    /** Beside the name of the centred one. */
    tool?: Snippet<[T]>;
    /** Another one is centred, the first one included. */
    onstep?: (item: T) => void;
    onpick: (item: T) => void;
    /** The Delete key on the centred one. */
    ondelete?: (item: T) => void;
    onclose: () => void;
  } = $props();

  let index = $state(untrack(() => start));
  const centred = $derived(items[Math.min(index, items.length - 1)]);
  // Only the centred one drives this; what the listener itself reads and writes is not followed.
  $effect(() => {
    const item = centred;
    if (item) untrack(() => onstep?.(item));
  });

  let dialog = $state<HTMLDialogElement>();
  $effect(() => {
    const node = dialog;
    if (!node) return;
    node.showModal();
    node.focus();
    return () => node.close();
  });
  // A pressed tool may be gone with what it changed: the keys stay the strip's.
  $effect(() => {
    void items;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
  });

  /** How far one sits from the centre: the short way round when there are enough that the ends stay out of sight. */
  function offset(at: number) {
    const count = items.length;
    const distance = at - index;
    if (count < 7) return distance;
    return distance > count / 2 ? distance - count : distance < -count / 2 ? distance + count : distance;
  }
  function key(event: KeyboardEvent) {
    const by = chord(event) || (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0);
    if (by) {
      event.preventDefault();
      index = (index + by + items.length) % items.length;
    } else if (event.key === "Enter" && !(event.target as Element).closest(".foot")) {
      event.preventDefault();
      if (centred) onpick(centred);
    } else if (event.key === "Delete" && centred) ondelete?.(centred);
  }
</script>

<dialog bind:this={dialog} class="carousel" aria-label={label} tabindex="-1" oncancel={(event) => { event.preventDefault(); onclose(); }}
  onclick={(event) => { if (event.target === dialog) onclose(); }} onkeydown={key}>
  <div class="strip">
    {#each items as item, at (item.id)}
      {@const away = offset(at)}
      <button type="button" class="card" aria-current={at === index ? "true" : undefined} aria-label={item.label} tabindex={at === index ? 0 : -1} class:far={Math.abs(away) > 2}
        style:--away={away} style:--distance={Math.abs(away)} onclick={() => { index = at; onpick(item); }}>{@render card(item)}</button>
    {/each}
    <div class="foot"><p aria-live="polite">{centred?.label ?? ""}</p>{#if centred}{@render tool?.(centred)}{/if}</div>
  </div>
</dialog>

<style>
  :global(:root body) dialog.carousel {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    outline: none;
    /* Not hidden: the browser would still scroll it to a card past the edge. */
    overflow: clip;
  }
  .carousel[open] {
    display: grid;
    align-content: center;
  }
  /* The window behind stays as it is: nothing veils it but the strip. */
  :global(:root body) dialog.carousel::backdrop {
    background: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .strip {
    --w: min(400px, 68vw);
    --h: calc(var(--w) * 0.62);
    position: relative;
    height: calc(var(--h) + 116px);
    border-block: 1px solid var(--hairline);
    background: var(--solid-panel);
    transition: background-color var(--motion-ms, 160ms) ease;
  }
  /* Each card sits by its distance from the centre: that one large, the rest smaller and dimmer. */
  .card {
    position: absolute;
    top: calc(36px + var(--h) / 2);
    left: 50%;
    z-index: calc(10 - var(--distance));
    width: var(--w);
    height: var(--h);
    padding: 0;
    background: none;
    opacity: calc(1 - var(--distance) * 0.3);
    transform: translate(calc(-50% + var(--away) * var(--w) * (1 - var(--distance) * 0.06)), -50%) scale(calc(1 - var(--distance) * 0.22));
    transition: transform calc(var(--motion-ms, 160ms) * 2.4) cubic-bezier(0.22, 1, 0.36, 1), opacity calc(var(--motion-ms, 160ms) * 2.4) ease;
    will-change: transform;
  }
  .card.far {
    opacity: 0;
    pointer-events: none;
  }
  .card:focus-visible {
    outline: none;
  }
  /* What a card draws is a window: the same frame for every strip. */
  .card > :global(.window) {
    width: 100%;
    height: 100%;
    overflow: hidden;
    border: 1px solid var(--line, var(--hairline));
    border-radius: min(12px, var(--r-panel));
  }
  .card[aria-current="true"] > :global(.window) {
    outline: 2px solid var(--ink);
    outline-offset: 4px;
  }
  .foot {
    position: absolute;
    inset: auto 0 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 34px;
  }
  p {
    max-width: none;
    margin: 0;
    color: var(--ink);
    font: 600 var(--fs-title) / 1.3 var(--font-ui);
    text-align: center;
  }
</style>
