<script lang="ts">
  import { onMount, tick } from "svelte";
  import { buildStore } from "../build.svelte";
  import Icon from "../Icon.svelte";
  import RikaConversation from "./RikaConversation.svelte";
  import RikaFocus from "./RikaFocus.svelte";
  import RikaInput from "./RikaInput.svelte";
  import { rika } from "./session.svelte";
  import { standsForRika } from "./standIn.svelte";

  /**
   * Rika over any page (Ctrl + R): a card in the bottom-right corner, over the page, which keeps its width; "Dock to
   * the side" stands her beside the page, which narrows for her. One component in both places, so a draft survives the
   * move. Opened by hand it takes focus; opened by itself (an approval, a plan, a brain dump) it leaves focus where it
   * was. Escape, Close or Ctrl + R again closes it and gives focus back. `onpage` opens her own page.
   */
  let { onpage }: { onpage: () => void } = $props();
  let field = $state<RikaInput>();
  let width = $state(0);
  const side = $derived(rika.dock.side);
  const waiting = $derived(rika.pending.length + rika.pendingPlans.length);
  standsForRika({ active: () => true, focus: () => field?.focus(), conversation: () => true });

  onMount(() => {
    const back = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    if (!rika.dock.auto) field?.focus();
    return () => void tick().then(() => {
      if (document.activeElement !== document.body) return;
      if (back?.isConnected && back.getClientRects().length) back.focus({ preventScroll: true });
      else document.getElementById("main-content")?.focus({ preventScroll: true });
    });
  });
  // Toasts stand beside her, not under her (ui/ToastStack.svelte), and so does the calendar's pill where she lies over the page.
  $effect(() => {
    const { style } = document.documentElement;
    style.setProperty("--dock-w", `${width + 8}px`);
    if (!side) style.setProperty("--card-w", `${width + 20}px`);
    return () => { style.removeProperty("--dock-w"); style.removeProperty("--card-w"); };
  });
  function keydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    rika.closeDock();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="dock pane" class:side bind:offsetWidth={width} style:--editor-room={`${buildStore.editorRoom}px`} aria-label={side ? "Rika side panel" : "Rika floating panel"} onkeydown={keydown}>
  <header>
    <h2>Rika</h2>
    {#if waiting}<span class="waiting">{waiting} waiting</span>{/if}
    <span class="tools">
      <button type="button" class="icon-button" aria-label="Open Rika's page" title="Open her page" onclick={onpage}><Icon name="expand" size={16} /></button>
      <button type="button" class="icon-button place" aria-label={side ? "Float" : "Dock to the side"} title={side ? "Float in the corner" : "Dock to the side"} onclick={() => (rika.dock.side = !side)}><Icon name={side ? "float" : "dock-side"} size={16} /></button>
      <button type="button" class="icon-button" aria-label="Close Rika" title="Close · Ctrl R" onclick={() => rika.closeDock()}><Icon name="close" size={16} /></button>
    </span>
  </header>
  <div class="scroll"><RikaConversation brief /></div>
  <div class="foot"><RikaFocus /><RikaInput bind:this={field} /></div>
</aside>

<style>
  .dock {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .side {
    width: clamp(320px, 27vw, 420px);
  }
  .dock:not(.side) {
    position: fixed;
    right: calc(var(--editor-room) + 20px);
    bottom: 20px;
    z-index: 30;
    width: clamp(340px, 28vw, 420px);
    height: min(560px, calc(100dvh - 40px));
  }
  /* Over the page she is an overlay: solid enough to read, lifted off it. */
  .dock:not(.side)::before {
    background: var(--solid-panel);
    box-shadow: var(--overlay-shadow);
  }
  header {
    display: flex;
    align-items: center;
    flex: none;
    gap: 10px;
    min-height: 52px;
    padding: 0 8px 0 16px;
    border-bottom: 1px solid var(--hairline);
  }
  h2 {
    margin: 0;
  }
  .waiting {
    color: var(--warning);
    font-size: var(--fs-label);
  }
  .tools {
    display: flex;
    gap: 2px;
    margin-left: auto;
  }
  .scroll {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
    padding: 14px 16px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .foot {
    flex: none;
    padding: 0 12px 12px;
  }
  @media (max-width: 760px) {
    .dock.dock {
      position: fixed;
      inset: var(--gap);
      z-index: 38;
      width: auto;
      height: auto;
    }
    .place {
      display: none;
    }
    .dock.dock::before {
      background: var(--solid-panel);
    }
  }
</style>
