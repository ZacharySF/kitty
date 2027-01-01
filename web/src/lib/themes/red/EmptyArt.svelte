<script lang="ts">
  import { stage } from "../stage.svelte";
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- The face from the cover's black block. -->
{#if cover.pieces}<img src={cover.pieces.face} alt="" width="304" height="330" data-figure {@attach stage.figure} />{/if}

<style>
  img {
    display: block;
    width: auto;
    height: min(330px, 42vh);
  }
</style>
