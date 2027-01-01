<script lang="ts">
  import { stage } from "../stage.svelte";
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- The girl, from her crown to her belt. -->
{#if cover.pieces}<img src={cover.pieces.girl} alt="" width="252" height="360" data-figure {@attach stage.figure} />{/if}

<style>
  img {
    display: block;
    width: auto;
    height: min(360px, 45vh);
  }
</style>
