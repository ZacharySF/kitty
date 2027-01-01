<script lang="ts">
  import { cover } from "./cover";
  import { daylight } from "../daylight.svelte";
  $effect(() => void cover.load());
</script>

<!-- The big wheel, seen straight on. -->
{#if cover.pieces}<img src={cover.pieces[daylight.sleeve].disc} alt="" width="44" height="44" />{/if}

<style>
  img {
    display: block;
    animation: turn 1.2s linear infinite;
  }
  @keyframes turn {
    to {
      rotate: 360deg;
    }
  }
</style>
