<script lang="ts">
  import SleepingCat from "../themes/art/SleepingCat.svelte";

  /** Rika on home: asleep, awake, or at work for him. What she is made of is in here alone. */
  let { mood, size = 150 }: { mood: "asleep" | "awake" | "working"; /** How wide she is, in px. */ size?: number } = $props();
</script>

<span style:width={`${size}px`}><SleepingCat awake={mood !== "asleep"} busy={mood === "working"} /></span>

<style>
  span,
  span > :global(svg) {
    display: block;
  }
  span > :global(svg) {
    width: 100%;
  }
</style>
