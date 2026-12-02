<script lang="ts">
  /** Small stroke glyphs the plan views share: the exam flag, a tick, paging chevrons, the return petal, play. */
  let { name, size = 14 }: { name: "flag" | "check" | "left" | "right" | "petal" | "play"; size?: number } = $props();
  const PATHS = {
    flag: "M5 21V4M5 4h11l-2 4 2 4H5",
    check: "M5 12.5l4.5 4.5L19 7.5",
    left: "M15 5l-7 7 7 7",
    right: "M9 5l7 7-7 7",
    petal: "M12 3c3 3 3 6 0 9-3-3-3-6 0-9zM12 21c-3-3-3-6 0-9 3 3 3 6 0 9zM3 12c3-3 6-3 9 0-3 3-6 3-9 0zM21 12c-3 3-6 3-9 0 3-3 6-3 9 0z",
    play: "M8 5l11 7-11 7z",
  };
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>

<style>
  svg {
    flex: none;
    display: block;
  }
</style>
