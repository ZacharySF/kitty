<script lang="ts">
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- One drop of the script's ink falls, lands and is gone. -->
{#if cover.pieces}<img src={cover.pieces.drop} alt="" width="24" height="38" />{/if}

<style>
  img {
    display: block;
    margin: 30px;
    transform-origin: 50% 100%;
    animation: drop 1.2s linear infinite;
  }
  @keyframes drop {
    0% {
      transform: translateY(-30px) scale(0.4);
      opacity: 0;
      animation-timing-function: ease-out;
    }
    18% {
      transform: translateY(-30px);
      opacity: 1;
      animation-timing-function: cubic-bezier(0.55, 0, 1, 0.45);
    }
    70% {
      transform: translateY(30px);
      opacity: 1;
      animation-timing-function: ease-out;
    }
    80% {
      transform: translateY(30px) scale(2.2, 0.12);
      opacity: 0.9;
    }
    90%,
    100% {
      transform: translateY(30px) scale(2.6, 0.05);
      opacity: 0;
    }
  }
</style>
