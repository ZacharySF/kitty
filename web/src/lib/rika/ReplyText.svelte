<script lang="ts">
  import { places } from "./places.svelte";
  import { replyParts } from "./rika";

  /** What Rika wrote; the files and agent chats she names are links that open them. */
  let { text }: { text: string } = $props();
</script>

{#each replyParts(text) as part, index (index)}{#if part.link}<button type="button" class="place" onclick={() => void places.follow(part.link!)}>{part.text}</button>{:else}{part.text}{/if}{/each}

<style>
  .place {
    display: inline;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    text-decoration: underline;
    text-decoration-color: var(--subtle);
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .place:hover {
    text-decoration-color: currentColor;
  }
</style>
