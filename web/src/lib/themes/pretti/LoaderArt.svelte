<script lang="ts">
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- The face's one eye, a star. -->
{#if cover.pieces}<img src={cover.pieces.star} alt="" width="44" height="44" />{/if}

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
