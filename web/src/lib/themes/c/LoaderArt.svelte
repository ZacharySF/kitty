<script lang="ts">
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- The mansion's clock, turning once in 1.2 s. -->
{#if cover.pieces}<img src={cover.pieces.clock} alt="" width="44" height="44" data-clock />{/if}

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
