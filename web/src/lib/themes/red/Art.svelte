<script lang="ts">
  import { paced } from "../cover/paced.svelte";
  import { stage } from "../stage.svelte";
  import { CROSS, cover } from "./cover";

  /** The cross from the cover's foot, on a chain of its own ring, hangs from the window's upper edge and swings behind
   *  every page: 2.4 degrees to each side in 6.5 s. On Home at the left, where nothing stands, else at the right. */
  $effect(() => void cover.load());

  /** The cross is 150 px high and its foot 420 px down. */
  const scale = 150 / (CROSS.foot - CROSS.top), top = 420 - CROSS.foot * scale;
  // The rings are the cover's, small and upright, one in the next, up past the edge.
  const wide = 26, long = Math.round((wide * CROSS.link.width) / CROSS.link.height);
  const links: number[] = [];
  for (let y = top - long + 14; y > -long; y -= long - 11) links.push(y);
</script>

{#if cover.pieces}
  <div class="place" class:home={stage.home} class:out={stage.empty} {@attach paced(20)}>
    <div class="line">
      {#each links as y, n (y)}<img src={cover.pieces.link} alt="" style="left: {-long / 2}px; top: {y + (long - wide) / 2}px; width: {long}px; height: {wide}px; transform: rotate(90deg) scaleY({n % 2 ? -1 : 1})" />{/each}
      <img src={cover.pieces.cross} alt="" style="left: {-CROSS.pin * scale}px; top: {top}px; width: {CROSS.width * scale}px; height: {CROSS.height * scale}px" />
    </div>
  </div>
{/if}

<style>
  .place,
  .line,
  img {
    position: absolute;
  }
  .place {
    top: 0;
    left: 0;
    opacity: 0.45;
    transform: translateX(84vw);
    transition: transform 0.8s cubic-bezier(0.65, 0, 0.35, 1), opacity 0.8s ease;
  }
  .home {
    opacity: 0.85;
    transform: translateX(19.5vw);
  }
  .out {
    opacity: 0;
  }
  .line {
    animation: swing 3.25s cubic-bezier(0.37, 0, 0.63, 1) infinite alternate;
  }
  @keyframes swing {
    from {
      transform: rotate(-2.4deg);
    }
    to {
      transform: rotate(2.4deg);
    }
  }
</style>
