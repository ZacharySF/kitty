<script lang="ts">
  import Icon from "../Icon.svelte";
  import { talkClock } from "../rika/rika";
  import { hearing } from "./hearing.svelte";

  /** Says that the microphone runs wherever its dot in the drawing tools is not on screen: for how long, the way back, and Stop. */
  let now = $state(Date.now());
  $effect(() => { const timer = setInterval(() => (now = Date.now()), 1000); return () => clearInterval(timer); });
  // The window says it too, where others list it.
  const MARK = "● ";
  $effect(() => {
    const add = () => { if (!document.title.startsWith(MARK)) document.title = MARK + document.title; }, watch = new MutationObserver(add);
    add();
    watch.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => { watch.disconnect(); if (document.title.startsWith(MARK)) document.title = document.title.slice(MARK.length); };
  });
</script>

{#if hearing.page !== null && !hearing.seen}
  <div class="hearing" role="group" aria-label="Recording">
    <button type="button" class="back" title="To the page it is recorded on" onclick={() => { location.hash = `#notes/${hearing.page}`; }}><span class="dot" aria-hidden="true"></span>Recording<time>{talkClock((now - hearing.began) / 1000)}</time></button>
    <button type="button" class="icon-button" aria-label="Stop recording" title="Stop" onclick={() => void hearing.stop()}><Icon name="close" size={13} /></button>
  </div>
{/if}

<style>
  .hearing { position: fixed; right: 20px; bottom: 20px; z-index: 39; display: flex; align-items: center; gap: 2px; padding: 4px; border: 1px solid var(--hairline); border-radius: min(10px, var(--r-panel)); background: var(--solid-panel); }
  .back { display: flex; align-items: center; gap: 8px; height: var(--control-h); padding: 0 8px; border-radius: var(--r-item); background: none; color: var(--ink); font: 400 var(--fs-control) / 1 var(--font-ui); }
  .back:hover { background: var(--wash); }
  time { color: var(--muted); font-variant-numeric: tabular-nums; }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--error); }
</style>
