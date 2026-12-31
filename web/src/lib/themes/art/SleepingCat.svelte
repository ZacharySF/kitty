<script lang="ts">
  /** Default empty-state art (contract.ts `EmptyArt`): a line-art kitty asleep on a cushion. On home she is Rika: `awake` she lifts
   *  her head, and `busy` her tail moves. */
  let { awake = false, busy = false }: { awake?: boolean; busy?: boolean } = $props();
</script>

<svg class="sleeping-cat" class:awake class:busy viewBox="0 0 160 100" aria-hidden="true">
  <ellipse class="cushion" cx="84" cy="87" rx="66" ry="7.5" />
  <path class="body" d="M48 85C40 61 58 41 90 41C118 41 136 58 133 80C135 91 121 93 105 91C93 90 60 92 48 85Z" />
  <path class="line" d="M48 85C40 61 58 41 90 41C118 41 136 58 133 80" />
  <path class="line soft" d="M104 55C117 60 124 71 121 85" />
  <path class="line tail" d="M133 80C135 91 121 93 105 91C93 90 83 89 74 87" />
  <g class="face">
    <path class="head" d="M36 85C30 75 31 63 39 57L37 44L50 52C54 51 60 51 64 52L75 45L74 58C80 65 80 77 75 85Z" />
    <path class="ear" d="M40.5 55.5 39.6 49 46.5 53Z" />
    <path class="ear" d="M71.5 54.5 71.9 49 65.6 53Z" />
    <path class="fine shut" d="M44 68.5q4 3.2 8 0M59.5 68.5q4 3.2 8 0" />
    <path class="open" d="M45.7 68a2.3 3.1 0 1 0 4.6 0a2.3 3.1 0 1 0-4.6 0M61.2 68a2.3 3.1 0 1 0 4.6 0a2.3 3.1 0 1 0-4.6 0" />
    <path class="nose" d="M54.4 73.6h3.4l-1.7 1.9Z" />
    <path class="fine faint" d="M41 75.5 30 74.5M41 78.5 31 81M71 75.5l11-1M71 78.5l10 2.5" />
  </g>
  <path class="fine" d="M46 85q4.5-4.2 9 0M58 85q4.5-4.2 9 0" />
  <g class="zs">
    <text x="84" y="36">z</text>
    <text x="93" y="26" class="z2">z</text>
    <text x="104" y="15" class="z3">z</text>
  </g>
</svg>

<style>
  .sleeping-cat {
    width: 150px;
    height: auto;
    overflow: visible;
  }
  .cushion {
    fill: color-mix(in srgb, var(--violet) 10%, transparent);
    stroke: var(--hairline, var(--border));
  }
  .line,
  .head,
  .fine {
    fill: none;
    stroke: color-mix(in srgb, var(--ink) 78%, transparent);
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .head,
  .body {
    fill: var(--solid-void, var(--br-void));
  }
  .soft {
    stroke: color-mix(in srgb, var(--ink) 38%, transparent);
    stroke-width: 1.3;
  }
  .fine {
    stroke-width: 1.3;
  }
  .faint {
    stroke: color-mix(in srgb, var(--ink) 34%, transparent);
    stroke-width: 1;
  }
  .ear {
    fill: color-mix(in srgb, var(--c1) 55%, transparent);
  }
  .nose {
    fill: var(--c1);
  }
  .face {
    transform-origin: 74px 78px;
    transition: transform 900ms cubic-bezier(0.3, 0, 0.2, 1);
  }
  .shut,
  .open {
    transition: opacity 300ms;
  }
  .open {
    fill: var(--ink);
    opacity: 0;
  }
  .zs {
    transition: opacity 500ms;
  }
  /* She breathes a few times, then lies still: a page at rest draws nothing. */
  .zs text {
    fill: var(--violet);
    font: 600 11px var(--font-ui);
    opacity: 0.9;
    transform: translateY(-2px);
    animation: kitty-z 3.6s ease-in-out 4.5 backwards;
  }
  .zs .z2 {
    font-size: 9px;
    animation-delay: 0.5s;
  }
  .zs .z3 {
    font-size: 7.5px;
    animation-delay: 1s;
  }
  .awake .face {
    transform: translate(-3px, -11px) rotate(7deg);
  }
  .awake :is(.zs, .shut) {
    opacity: 0;
  }
  .awake .open {
    opacity: 1;
    transition-delay: 350ms;
  }
  .busy .tail {
    transform-origin: 133px 80px;
    animation: kitty-tail 1.9s ease-in-out infinite alternate;
  }
  @keyframes kitty-z {
    0%,
    100% { opacity: 0.25; transform: translateY(2px); }
    50% { opacity: 0.9; transform: translateY(-2px); }
  }
  @keyframes kitty-tail {
    from { transform: rotate(2deg); }
    to { transform: rotate(-9deg); }
  }
</style>
