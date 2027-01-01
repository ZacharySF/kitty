<script lang="ts">
  import { letters } from "./letters.svelte";
  import { lettersWord } from "./things";
  import type { Waiting } from "./waiting.svelte";

  /** What Rika needs a yes for, beside the cat: her questions, a line each, and how many letters she wrote, which opens them. */
  let { waiting, onask }: { waiting: Waiting; /** One of her questions is to be answered. */ onask: () => void } = $props();
</script>

<div data-on-art={waiting.asks.length || letters.waiting.length ? "" : undefined}>
  {#each waiting.asks as ask (ask.key)}
    <button type="button" class="thing-row" title={ask.name} onclick={onask}><b>{ask.name}</b></button>
  {/each}
  {#if letters.waiting.length}<button type="button" class="thing-row" onclick={() => letters.show()}>{lettersWord(letters.waiting.length)}</button>{/if}
</div>
