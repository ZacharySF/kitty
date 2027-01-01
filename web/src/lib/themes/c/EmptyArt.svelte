<script lang="ts">
  import { stage } from "../stage.svelte";
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- One of the paper dolls from the cover's foot. -->
{#if cover.pieces}<img src={cover.pieces.doll} alt="" width="78" height="210" data-figure {@attach stage.figure} />{/if}

<style>
  img {
    display: block;
    width: auto;
    height: min(210px, 26vh);
  }
</style>
