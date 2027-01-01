<script lang="ts">
  import { stage } from "../stage.svelte";
  import { cover } from "./cover";
  import { daylight } from "../daylight.svelte";
  $effect(() => void cover.load());
</script>

<!-- The rider's line, alone. -->
{#if cover.pieces}<img src={cover.pieces[daylight.sleeve].rider} alt="" width="222" height="420" data-figure {@attach stage.figure} />{/if}

<style>
  img {
    display: block;
    width: auto;
    height: min(420px, 50vh);
  }
</style>
