<script lang="ts" generics="T extends { id: number; left: number }">
  import type { Snippet } from "svelte";

  /**
   * The app's toast stack, bottom-right. Toasts overlap as a deck;
   * pointer or keyboard focus inside fans it out and pauses every countdown. Each toast's
   * `left` (ms) counts down in place and its life line shrinks with it; at zero it is
   * dismissed. The notification stack and Rika's reply stack share this look.
   * Content classes for `toast`: .top (.dot, .when, .x), strong, .body, .acts.
   */
  let {
    items,
    total,
    label,
    toast,
    ondismiss,
    tone,
    hold,
    offset = "0px",
    publish,
  }: {
    items: T[];
    /** The full countdown, for the life line. */
    total: number;
    label: string;
    toast: Snippet<[T]>;
    ondismiss: (item: T) => void;
    /** A CSS colour for the toast's edge, dot and life line. */
    tone?: (item: T) => string;
    /** A held toast does not count down (a reply still being written). */
    hold?: (item: T) => boolean;
    /** Extra room below the stack, e.g. another stack's height. */
    offset?: string;
    /** A root custom property that receives the stack's height plus its gap. */
    publish?: string;
  } = $props();
  let hovered = $state(false);
  let focused = $state(false);
  const paused = $derived(hovered || focused);
  const TICK = 100;
  let list = $state<HTMLElement>();

  const counting = $derived(items.length > 0 && !paused);
  $effect(() => {
    if (!counting) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      for (const item of items) if (!hold?.(item)) item.left -= TICK;
      for (const item of items.filter((item) => item.left <= 0)) ondismiss(item);
    }, TICK);
    return () => clearInterval(timer);
  });
  $effect(() => {
    if (!publish) return;
    const root = document.documentElement;
    if (!list) {
      root.style.removeProperty(publish);
      return;
    }
    const node = list;
    const measure = new ResizeObserver(() => root.style.setProperty(publish, `${Math.ceil(node.getBoundingClientRect().height) + 8}px`));
    measure.observe(node);
    return () => {
      measure.disconnect();
      root.style.removeProperty(publish);
    };
  });
</script>

{#if items.length}
  <ol
    bind:this={list}
    class="toasts"
    class:spread={paused}
    aria-label={label}
    aria-live="polite"
    style:--offset={offset}
    onpointerenter={() => (hovered = true)}
    onpointerleave={() => (hovered = false)}
    onfocusin={() => (focused = true)}
    onfocusout={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) focused = false; }}
  >
    {#each items as item, index (item.id)}
      <li class="toast" style:--d={items.length - 1 - index} style:--tone={tone?.(item)}>
        {@render toast(item)}
        <span class="life" aria-hidden="true" data-countdown={item.left} style:--left={item.left / total}></span>
      </li>
    {/each}
  </ol>
{/if}

<style>
  .toasts {
    position: fixed;
    /* Rika's dock, while open, keeps the stack beside it rather than under it. */
    right: calc(var(--dock-w, 0px) + 20px);
    /* The calendar has its pill below them. */
    bottom: calc(20px + var(--page-foot, 0px) + var(--offset));
    z-index: 40;
    display: grid;
    width: min(330px, calc(100vw - 32px));
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .toast {
    --tone: var(--violet);
    position: relative;
    grid-area: 1 / 1;
    align-self: end;
    display: grid;
    gap: 3px;
    padding: 8px 8px 12px 14px;
    overflow: hidden;
    border: 1px solid var(--hairline);
    border-radius: var(--r-panel);
    background: var(--solid-raised);
    box-shadow: var(--overlay-shadow);
    transform: translateY(calc(var(--d) * -12px)) scale(calc(1 - var(--d) * 0.05));
    opacity: calc(1 - var(--d) * 0.28);
    z-index: calc(10 - var(--d));
    transition: transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 260ms;
    animation: rise 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .spread .toast {
    transform: translateY(calc(var(--d) * -100% - var(--d) * 8px));
    opacity: 1;
  }
  @keyframes rise {
    from {
      transform: translateY(24px);
      opacity: 0;
    }
  }
  .toast :global(.top) {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .toast :global(.when) {
    color: var(--subtle);
  }
  .toast :global(.dot) {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: min(2px, var(--r-panel));
    background: var(--tone);
  }
  .toast :global(.x) {
    width: 26px;
    height: 26px;
    margin-left: auto;
  }
  .toast :global(strong) {
    overflow: hidden;
    font: 600 var(--fs-control) var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .toast :global(.body) {
    padding-right: 8px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .toast :global(.acts) {
    display: flex;
    gap: 6px;
    margin-top: 8px;
  }
  /* Its time left. */
  .life {
    position: absolute;
    inset: auto 0 0;
    height: 2px;
    background: var(--tone);
    transform: scaleX(var(--left));
    transform-origin: left;
    transition: transform 100ms linear;
  }
  @media (max-width: 760px) {
    .toasts {
      right: 16px;
      bottom: calc(76px + env(safe-area-inset-bottom) + var(--offset));
    }
  }
</style>
