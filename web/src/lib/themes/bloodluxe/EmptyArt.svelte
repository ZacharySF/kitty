<script lang="ts">
  import { stage } from "../stage.svelte";
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- The kneeling knight among her swords, from the cover's field. -->
{#if cover.pieces}<img src={cover.pieces.knight} alt="" width="300" height="207" data-figure {@attach stage.figure} />{/if}

<style>
  img {
    display: block;
    width: auto;
    height: min(207px, 26vh);
  }
</style>
