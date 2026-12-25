<script lang="ts">
  import { rich } from "./parts";

  /** A resume's text as it prints: bold, italic and links, without their marks. */
  let { text }: { text: string } = $props();
</script>

{#each rich(text) as word, i (i)}{#if word.as === "b"}<b>{word.text}</b>{:else if word.as === "i"}<i>{word.text}</i>{:else if word.as === "u"}<u>{word.text}</u>{:else}{word.text}{/if}{/each}

<style>
  b {
    font-weight: 600;
  }
</style>
