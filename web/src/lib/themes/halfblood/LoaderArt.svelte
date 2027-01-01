<script lang="ts">
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- Half the sun, half the moon. -->
{#if cover.pieces}<img src={cover.pieces.disc} alt="" width="44" height="44" />{/if}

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
