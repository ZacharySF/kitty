<script lang="ts">
  import type { Snippet } from "svelte";
  import { ASK, PROMPTS } from "./data";
  import RikaField from "./RikaField.svelte";

  /**
   * A chat start's hero, as the shipped layout draws it (q1 A): the question as a Fraunces
   * title, one large field, its prompts as chips. `below` replaces the chips.
   */
  let { ask = ASK, prompts = PROMPTS, text = "", below }: { ask?: string; prompts?: string[]; text?: string; below?: Snippet } = $props();
</script>

<div class="hero">
  <h1>{ask}</h1>
  <RikaField hero {text} placeholder="Ask Rika…" />
  {#if below}{@render below()}{:else}
    <div class="prompts">{#each prompts as prompt (prompt)}<span class="pill">{prompt}</span>{/each}</div>
  {/if}
</div>

<style>
  .hero {
    display: grid;
    gap: 22px;
    width: min(820px, 100%);
    margin: 0 auto;
  }
  h1 {
    margin: 0;
    font: 400 46px / 1.1 var(--font-title);
    letter-spacing: -0.015em;
  }
  .prompts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .prompts .pill {
    font-size: 13px;
  }
</style>
