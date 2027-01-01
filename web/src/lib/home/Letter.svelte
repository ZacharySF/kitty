<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { still } from "../motion";
  import type { RikaDraft } from "../rika/rika";

  /** One of Rika's letters, whole, over the page: to whom, what about, its words, and Send. Escape or a press beside it puts it back. */
  let { letter, onsend, onclose }: { letter: RikaDraft; onsend: () => void; onclose: () => void } = $props();
  let sheet: HTMLElement;
  // Not its button: a letter does not go by one Enter.
  onMount(() => sheet.focus());
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<section class="letter" bind:this={sheet} tabindex="-1" aria-label={`Letter to ${letter.to}`} transition:fade={{ duration: still() ? 0 : 400 }}
  onclick={(event) => { if (event.target === sheet) onclose(); }} onkeydown={(event) => { if (event.key === "Escape") { event.preventDefault(); onclose(); } }}>
  <div>
    <small>{letter.to}</small>
    <h2>{letter.subject}</h2>
    <p>{letter.body}</p>
    <button type="button" class="button primary" onclick={onsend}>Send</button>
  </div>
</section>

<style>
  .letter {
    position: absolute;
    inset: 0;
    z-index: 4;
    overflow: hidden auto;
    background: var(--solid-void);
    outline: none;
  }
  .letter > div {
    width: min(620px, calc(100% - 40px));
    margin: 29.6cqh 20px 60px max(20px, calc(100cqw / 3));
  }
  small {
    display: block;
    color: var(--muted);
    font-size: 15px;
    line-height: 22px;
  }
  :global(:root body) .letter h2 {
    margin: 2px 0 22px;
    font: 400 28px / 36px var(--font-ui);
  }
  p {
    margin: 0 0 26px;
    color: var(--ink);
    font-size: 19px;
    line-height: 30px;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  :global(:root body) .letter .button {
    height: 36px;
    padding: 0 16px;
    font-size: 15px;
  }
</style>
