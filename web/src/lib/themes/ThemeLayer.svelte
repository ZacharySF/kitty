<script lang="ts">
  import { onMount } from "svelte";
  import { THEME_EVENT } from "./index";
  import type { AnyView } from "../workspace";
  import { themeMotif } from "./motif.svelte";
  import { stage } from "./stage.svelte";

  /**
   * The theme's layers outside any one component (contract.ts): its background art behind
   * every surface, its window frame above everything, and the focus ornament that petal,
   * bracket and glow focus styles draw around the keyboard-focused control (the 2px ring
   * itself is plain CSS on the control). Mounted once at the app root.
   */
  let { view = "today" }: { view?: AnyView } = $props();
  $effect.pre(() => { stage.view = view; });
  const ORNAMENTED = ["petal", "bracket", "glow"];
  let focusStyle = $state(document.documentElement.dataset.themeFocus ?? "ring");
  let target = $state<HTMLElement | null>(null);
  let box = $state({ left: 0, top: 0, width: 0, height: 0, radius: "0px" });
  const Art = $derived(themeMotif.module?.Art);
  const Frame = $derived(themeMotif.module?.Frame);
  const showFocus = $derived(!!target && ORNAMENTED.includes(focusStyle));

  /** Measures the control; `fresh` (a new control) always writes, since its radius may differ. */
  function place(fresh = false) {
    if (!target?.isConnected) {
      target = null;
      return;
    }
    const rect = target.getBoundingClientRect();
    if (!fresh && rect.left === box.left && rect.top === box.top && rect.width === box.width && rect.height === box.height) return;
    box = { left: rect.left, top: rect.top, width: rect.width, height: rect.height, radius: getComputedStyle(target).borderTopLeftRadius };
  }
  // While the ornament shows it follows its control each frame: a scroll, a resize or the page's own
  // layout moving the control (a panel opening, content arriving above it) all move it. Unchanged
  // boxes write nothing, so a still page costs one measurement a frame.
  $effect(() => {
    if (!showFocus) return;
    let frame = requestAnimationFrame(function follow() {
      place();
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  });

  onMount(() => {
    const syncTheme = () => queueMicrotask(() => (focusStyle = document.documentElement.dataset.themeFocus ?? "ring"));
    // Focus events also fire synchronously while Svelte updates the DOM (a focused node is
    // removed, a template focuses a field); state changes wait until that update is done.
    const focusIn = (event: FocusEvent) => {
      const element = event.target;
      // Top-layer dialogs and popovers paint above any page layer; their ring stays plain. The page
      // itself (`main`, focused after a jump from search) takes no ring, as its CSS says; nor does a line that says by its
      // own caret where one types (`data-own-caret`).
      const shown = element instanceof HTMLElement && element.matches(":focus-visible") && !element.matches("main, [data-own-caret]") && !element.closest("dialog, [popover]");
      // A field drawn as one box around its input (`data-focus-box`, as Rika's) takes the ornament on that box.
      const control = shown ? element.closest<HTMLElement>("[data-focus-box]") ?? element : null;
      queueMicrotask(() => {
        target = control;
        if (control) place(true);
      });
    };
    const focusOut = () => queueMicrotask(() => {
      if (!document.activeElement || document.activeElement === document.body) target = null;
    });
    window.addEventListener(THEME_EVENT, syncTheme);
    document.addEventListener("focusin", focusIn);
    document.addEventListener("focusout", focusOut);
    return () => {
      window.removeEventListener(THEME_EVENT, syncTheme);
      document.removeEventListener("focusin", focusIn);
      document.removeEventListener("focusout", focusOut);
    };
  });
</script>

{#if Art}
  <div class="theme-art" data-theme-art={themeMotif.id} data-still={stage.still ? "" : undefined} aria-hidden="true"><Art /></div>
{/if}
{#if Frame}
  <div class="theme-frame" data-theme-frame={themeMotif.id} aria-hidden="true"><Frame /></div>
{/if}
<div
  class="theme-focus"
  data-focus-style={focusStyle}
  hidden={!showFocus}
  aria-hidden="true"
  style:left={`${box.left}px`}
  style:top={`${box.top}px`}
  style:width={`${box.width}px`}
  style:height={`${box.height}px`}
  style:--focus-radius={box.radius}
></div>

<style>
  /* Behind every surface, above the root's backdrop (like PetalDrift). The module's art
     positions itself inside this window-sized box, which is its own compositing layer:
     scrolling, typing and the page's own motion above it never repaint the art. */
  .theme-art {
    position: fixed;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    pointer-events: none;
    contain: strict;
    will-change: transform;
  }
  .theme-art[data-still] :global(*) {
    animation-play-state: paused;
  }
  /* A page covers nearly all of it, unless it shows behind every page: there it holds still and costs nothing. */
  :global(:root:not([data-theme-through]):has(main.pane)) .theme-art :global(*) {
    animation-play-state: paused;
  }
  /* Above everything, edges only, never in the pointer's way. */
  .theme-frame {
    position: fixed;
    inset: 0;
    z-index: 900;
    pointer-events: none;
  }
  /* The ornament's shape comes from engine.css and the theme's module, per data-focus-style. */
  .theme-focus {
    position: fixed;
    z-index: 1000;
    pointer-events: none;
  }
  .theme-focus[hidden] {
    display: none;
  }
</style>
