<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * In full screen the page's header is gone: its controls wait above the top edge, behind a small grip, and slide in when
   * the pointer reaches the edge, the grip is pressed or the keyboard comes to them. The host element carries
   * `--strip`, how far what stands at the top steps down meanwhile.
   */
  let { host, children }: { host: HTMLElement | undefined; children: Snippet } = $props();
  let shown = $state(false);
  let strip = $state<HTMLElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  export function reveal() {
    shown = true;
    clearTimeout(timer);
    timer = setTimeout(hide, 2800);
  }
  function hide() {
    clearTimeout(timer);
    // Kept while the pointer or the keyboard is on it, or one of its menus is open.
    if (strip?.matches(":hover, :focus-within")) { timer = setTimeout(hide, 1200); return; }
    shown = false;
  }
  $effect(() => {
    const node = host;
    if (!node) return;
    const near = (event: PointerEvent) => { if (event.pointerType !== "touch" && event.clientY < 16) reveal(); };
    node.addEventListener("pointermove", near);
    return () => { clearTimeout(timer); node.removeEventListener("pointermove", near); node.style.removeProperty("--strip"); };
  });
  $effect(() => { if (shown) host?.style.setProperty("--strip", "44px"); else host?.style.removeProperty("--strip"); });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions (hover and focus only keep it there) -->
<header class:shown bind:this={strip} onpointerenter={reveal} onpointerleave={hide} onfocusin={reveal} onfocusout={() => setTimeout(hide, 0)}>{@render children()}</header>
<button type="button" class="handle" aria-label="Show page controls" aria-expanded={shown} title="Page controls" onclick={reveal}><span aria-hidden="true"></span></button>

<style>
  header {
    position: absolute; inset: 0 0 auto; z-index: 8;
    display: flex; align-items: center; justify-content: flex-end; gap: 6px; height: 48px; padding: 0 12px;
    border-bottom: 1px solid var(--hairline);
    background: var(--solid-panel);
    transform: translateY(-100%); opacity: 0;
    transition: transform var(--motion-ms, 160ms) var(--motion-ease, ease-out), opacity var(--motion-ms, 160ms) var(--motion-ease, ease-out);
  }
  header:is(.shown, :focus-within) { transform: none; opacity: 1; }
  .handle { position: absolute; top: 0; left: 50%; z-index: 7; display: grid; place-items: center; width: 64px; height: 14px; padding: 0; translate: -50% 0; background: none; }
  .handle span { width: 32px; height: 2px; background: var(--subtle); }
  .handle:is(:hover, :focus-visible) span { background: var(--accent); }
  .shown + .handle { opacity: 0; }
</style>
