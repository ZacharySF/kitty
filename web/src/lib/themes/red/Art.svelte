<script lang="ts">
  /**
   * red's ground: one hard black block (the paper margin round it is the Frame), signed at the
   * top right of home, "rika" in a fast blood-red brush hand whose drips keep running, slowly
   * (Reduce motion stills them). Original drawing, nothing traced.
   *
   * The rough brush letters are brush.source.svg rendered to WebP by
   * scripts/render-theme-art.mjs: as a live filter the turbulence re-ran on every frame the
   * drips ran. The drips stay vector and move.
   */
  import brush from "./brush-680.webp";
  const DRIPS = [
    [10, 57, 17, 4.4],
    [38, 57, 9, 3.4],
    [51, 57, 26, 4.6],
    [75, 57, 12, 3.8],
    [107, 57, 16, 3.6],
    [139, 13, 18, 3],
  ] as const;
</script>

<svg class="brush" viewBox="0 0 150 120" aria-hidden="true" data-ornament>
  <image href={brush} x="-10" y="-10" width="170" height="140" />
  <g fill="#d90d1a">
    {#each DRIPS as [x, y, length, width], index (index)}
      <path
        class="drip"
        style:animation-delay={`${-index * 2.3}s`}
        d={`M${x - width / 2} ${y - 2} L${x - width / 2.6} ${y + length} A${width * 0.75} ${width * 0.75} 0 1 0 ${x + width / 2.6} ${y + length} L${x + width / 2} ${y - 2} Z`}
      />
    {/each}
  </g>
</svg>

<style>
  .brush {
    position: absolute;
    right: calc(var(--red-side) + 1.6vw);
    top: 6vh;
    width: min(15vw, 220px);
    height: auto;
    overflow: visible;
    transform: rotate(-5deg);
  }
  .drip {
    transform-box: fill-box;
    transform-origin: 50% 0;
    animation: red-run calc(var(--motion-ms) * 80) ease-in-out infinite alternate;
  }
  /* A narrow window has no bare corner for it. */
  @media (max-width: 1180px) {
    .brush {
      display: none;
    }
  }
  @keyframes red-run {
    from {
      transform: scaleY(0.82);
    }
    to {
      transform: scaleY(1.12);
    }
  }
</style>
