<script lang="ts">
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- The orb with the eye, turning once in 1.2 s. -->
{#if cover.pieces}<img src={cover.pieces.eye} alt="" width="44" height="44" data-eye />{/if}

<style>
  img {
    display: block;
    animation: turn 1.2s cubic-bezier(0.45, 0, 0.55, 1) infinite;
  }
  @keyframes turn {
    to {
      rotate: 360deg;
    }
  }
</style>
