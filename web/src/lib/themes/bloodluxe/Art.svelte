<script lang="ts">
  /**
   * BloodLuxe's ground: a marbled red, white and blue sky (a striped gradient pulled through
   * turbulence) drifting slowly under a cream veil where home's words sit, a rose-dust ridge,
   * a vivid grass field and orange flame tongues that flicker on the theme's motion. The
   * flames are motif marks (`data-ornament`, hidden when the motif is off).
   *
   * The marble is marble.source.svg (a turbulence displacement over the window) rendered to
   * WebP by scripts/render-theme-art.mjs: as a live filter it re-ran on every frame.
   */
  import marble1440 from "./marble-1440.webp";
  import marble2880 from "./marble-2880.webp";
  const uid = $props.id();
  // Flame tongues on the grass, tucked into the bottom corners: x, base y, height, lean.
  const FLAMES = [
    [34, 892, 66, -6], [86, 900, 40, 4], [150, 896, 54, 8],
    [1300, 898, 46, 6], [1360, 890, 70, -8], [1412, 900, 42, 4],
  ] as const;
  const flame = ([x, y, h, lean]: readonly number[]) => {
    const w = h * 0.34;
    return `M${x - w} ${y} C${x - w * 1.1} ${y - h * 0.45} ${x + lean - w * 0.2} ${y - h * 0.62} ${x + lean} ${y - h}
      C${x + lean + w * 0.15} ${y - h * 0.7} ${x + w * 1.2} ${y - h * 0.5} ${x + w} ${y} Z`;
  };
  // Grass blades: a deterministic scatter so the field reads as painted, not flat.
  const BLADES = Array.from({ length: 170 }, (_, i) => {
    const x = (i * 97.3) % 1440;
    const y = 780 + ((i * 53.7) % 120);
    const h = 9 + ((i * 7) % 10);
    return `M${x.toFixed(1)} ${y.toFixed(1)} q${i % 2 ? 2 : -2} ${-h / 2} ${(i % 3) - 1} ${-h}`;
  }).join(" ");
</script>

<img class="marble" src={marble1440} srcset={`${marble1440} 1440w, ${marble2880} 2880w`} sizes="calc(max(100vw, 160vh) + 6vmax)" alt="" decoding="async" draggable="false" />

<svg class="scene" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <!-- a cream veil keeps the marble vivid at the sides and pale where home's words sit on it -->
    <linearGradient id="{uid}-veil" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fbf3e8" stop-opacity="0.4" />
      <stop offset="0.08" stop-color="#fbf3e8" stop-opacity="0.93" />
      <stop offset="0.42" stop-color="#fbf3e8" stop-opacity="0.93" />
      <stop offset="0.74" stop-color="#fbf3e8" stop-opacity="0.7" />
      <stop offset="0.82" stop-color="#fbf3e8" stop-opacity="0.2" />
    </linearGradient>
    <linearGradient id="{uid}-edges" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#000" />
      <stop offset="0.3" stop-color="#fff" />
      <stop offset="0.82" stop-color="#fff" />
      <stop offset="1" stop-color="#000" />
    </linearGradient>
    <mask id="{uid}-sides"><rect width="1440" height="900" fill="url(#{uid}-edges)" /></mask>
    <linearGradient id="{uid}-grass" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#55c234" />
      <stop offset="1" stop-color="#1f7d17" />
    </linearGradient>
  </defs>
  <rect width="1440" height="900" fill="url(#{uid}-veil)" mask="url(#{uid}-sides)" />
  <!-- rose-dust ridges (the far one paler) and the grass field, low along the foot -->
  <g transform="translate(0 56)">
    <path
      d="M0 676 L70 640 L150 660 L232 620 L300 648 L400 612 L480 650 L600 616 L700 652 L820 618 L900 646 L1000 604 L1090 640 L1180 610 L1270 646 L1360 616 L1440 632 L1440 740 L0 740 Z"
      fill="#e3b3ab"
    />
    <path
      d="M0 700 L90 650 L160 672 L250 626 L330 664 L420 640 L490 676 L580 650 L660 686 L780 644 L870 668 L950 630 L1040 660 L1120 628 L1210 664 L1290 642 L1360 660 L1440 646 L1440 740 L0 740 Z"
      fill="#c47d79"
    />
    <path d="M0 724 Q360 702 720 718 T1440 712 L1440 900 L0 900 Z" fill="url(#{uid}-grass)" />
  </g>
  <path d={BLADES} stroke="#9be86e" stroke-width="1.8" fill="none" stroke-linecap="round" opacity="0.8" />
</svg>

<!-- The flames: the scene's foot (y 800–900) in a box laid out like its slice, so their
     flicker is a transform on their own layer and never repaints the veil's mask. -->
<div class="slice">
  <svg class="flames" data-ornament viewBox="0 800 1440 100" aria-hidden="true">
    <defs>
      <linearGradient id="{uid}-flame" x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stop-color="#ffd23a" />
        <stop offset="0.45" stop-color="#ff7a12" />
        <stop offset="1" stop-color="#e2261b" />
      </linearGradient>
    </defs>
    {#each FLAMES as f, index (index)}
      <path d={flame(f)} fill="url(#{uid}-flame)" />
      <path d={flame([f[0], f[1], f[2] * 0.5, f[3] * 0.5])} fill="#ffe27a" />
    {/each}
  </svg>
</div>

<style>
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  /* object-fit: cover is the source's xMidYMid slice. */
  .marble {
    position: absolute;
    inset: -3vmax;
    width: calc(100% + 6vmax);
    height: calc(100% + 6vmax);
    object-fit: cover;
    user-select: none;
    /* Under a pixel a step: the window-wide layer redraws about once a second, not every frame. */
    animation: bloodluxe-drift calc(var(--motion-ms) * 280) steps(48) infinite alternate;
  }
  /* The scene's viewBox as `slice` lays it out: covering the window, centred. */
  .slice {
    position: absolute;
    left: 50%;
    top: 50%;
    width: max(100%, 160vh);
    aspect-ratio: 1440 / 900;
    translate: -50% -50%;
  }
  /* Scaled from the flames' common base (y 900, the box's foot), as the group was. */
  .flames {
    inset: auto 0 0;
    height: auto;
    aspect-ratio: 1440 / 100;
    overflow: visible;
    transform-origin: 50% 100%;
    animation: bloodluxe-flicker calc(var(--motion-ms) * 9) ease-in-out infinite alternate;
  }
  @keyframes bloodluxe-drift {
    to { transform: translate3d(-2.4vmax, 1.2vmax, 0) rotate(0.6deg); }
  }
  @keyframes bloodluxe-flicker {
    to { transform: scaleY(1.07); }
  }
</style>
