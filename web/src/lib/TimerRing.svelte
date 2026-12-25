<script lang="ts">
  /** The running timer at a glance: a small ring that drains as the phase runs, green on a break. */
  let { remaining, total, resting }: { remaining: number; total: number; resting: boolean } = $props();
  const left = $derived(total > 0 ? Math.min(1, Math.max(0, remaining / total)) : 0);
</script>

<svg class:resting width="22" height="22" viewBox="0 0 22 22" fill="none" stroke-width="2.5" aria-hidden="true">
  <circle class="track" cx="11" cy="11" r="9.75" />
  <circle class="left" cx="11" cy="11" r="9.75" pathLength="1" stroke-dasharray="1" stroke-dashoffset={1 - left} stroke-linecap="round" transform="rotate(-90 11 11)" />
</svg>

<style>
  svg {
    flex: none;
    stroke: var(--accent);
  }
  .resting {
    stroke: var(--success);
  }
  .track {
    opacity: 0.18;
  }
  .left {
    transition: stroke-dashoffset 260ms linear;
  }
  @media (prefers-reduced-motion: reduce) {
    .left {
      transition: none;
    }
  }
</style>
