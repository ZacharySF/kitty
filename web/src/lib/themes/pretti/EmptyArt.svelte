<script lang="ts">
  import { stage } from "../stage.svelte";
  import { cover } from "./cover";
  $effect(() => void cover.load());
</script>

<!-- The skull in the window's corner, as the cover's edges cut it, chewing. -->
{#if cover.pieces}
  <div data-figure {@attach stage.figure}>
    <img class="jaw" src={cover.pieces.jaw} alt="" /><img src={cover.pieces.skull} alt="" />
  </div>
{/if}

<style>
  div {
    position: fixed;
    right: 0;
    bottom: 0;
    width: 300px;
    height: 330px;
    pointer-events: none;
  }
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .jaw {
    animation: chew 2s cubic-bezier(0.45, 0, 0.55, 1) infinite;
  }
  @keyframes chew {
    25% {
      transform: translateY(10px);
    }
    50% {
      transform: none;
    }
  }
</style>
