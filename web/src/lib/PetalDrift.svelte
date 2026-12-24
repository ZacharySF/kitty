<script lang="ts">
  import { PETAL } from "./petal";

  /**
   * Sparse sakura petals falling behind the panes (Settings → Look). Under reduced motion they rest where they are.
   *
   * They fall all day on a page that is otherwise still, so each is one layer moved by the compositor alone, and all of
   * them step together 30 times a second: whole durations and delays in steps, so between two steps nothing is drawn.
   */
  const COUNT = 16;
  const RATE = 30;
  /** Keyframes below: a sway has 6 intervals, a tumble 2. */
  const SWAY = 6;
  const TUMBLE = 2;
  const colors = ["var(--c1)", "var(--c2)", "var(--c1)", "var(--c3)"];
  /** Deterministic scatter, so the sky looks the same on every load. */
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const petals = Array.from({ length: COUNT }, (_, index) => {
    const fall = Math.round((16 + random() * 12) * RATE);
    const late = Math.round(random() * fall);
    const sway = Math.round(((2.6 + random() * 2.4) * RATE) / SWAY);
    const tumble = Math.round(((4 + random() * 6) * RATE) / TUMBLE);
    const seconds = (steps: number) => `${steps / RATE}s`;
    return {
      size: 10 + random() * 8,
      style: [
        `left: ${(index / COUNT) * 100 + random() * (100 / COUNT)}%`,
        `opacity: ${0.35 + random() * 0.35}`,
        `--rest: ${6 + random() * 82}vh`,
        `--sway: ${8 + random() * 18}px`,
        `animation-duration: ${seconds(fall)}, ${seconds(sway * SWAY)}, ${seconds(tumble * TUMBLE)}`,
        `animation-timing-function: steps(${fall}), steps(${sway}), steps(${tumble})`,
        `animation-delay: ${seconds(-late)}`,
      ].join("; "),
      color: colors[index % colors.length],
    };
  });
</script>

<div class="petal-drift" data-petals aria-hidden="true">
  {#each petals as petal, index (index)}
    <svg width={petal.size} height={petal.size} viewBox="-6 -11 12 12" style={petal.style}><path d={PETAL} fill={petal.color} /></svg>
  {/each}
</div>

<style>
  .petal-drift {
    position: fixed;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    pointer-events: none;
  }
  svg {
    position: absolute;
    top: -18px;
    translate: 0 var(--rest);
    animation-name: fall, sway, tumble;
    animation-iteration-count: infinite;
    animation-direction: normal, alternate, normal;
  }
  @keyframes fall {
    from { translate: 0 0; }
    to { translate: 0 calc(100vh + 36px); }
  }
  /* A sine, in straight pieces. */
  @keyframes sway {
    0% { transform: translateX(calc(var(--sway) * -1)); }
    16.667% { transform: translateX(calc(var(--sway) * -0.866)); }
    33.333% { transform: translateX(calc(var(--sway) * -0.5)); }
    50% { transform: translateX(0); }
    66.667% { transform: translateX(calc(var(--sway) * 0.5)); }
    83.333% { transform: translateX(calc(var(--sway) * 0.866)); }
    100% { transform: translateX(var(--sway)); }
  }
  @keyframes tumble {
    0% { rotate: 0deg; scale: 1 1; }
    50% { rotate: 180deg; scale: 0.45 1; }
    100% { rotate: 360deg; scale: 1 1; }
  }
</style>
