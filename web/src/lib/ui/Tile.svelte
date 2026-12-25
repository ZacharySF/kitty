<script lang="ts">
  import { initial, toneOf } from "./tile";

  /** A name as a coloured letter, so a list of companies or classes reads at a glance. It is decoration: the name stands beside it. */
  let { name, size = 40, tone = toneOf(name) }: { name: string; size?: number; tone?: string } = $props();
</script>

<span class="tile" style:--tone={tone} style:--size={`${size}px`} aria-hidden="true">{initial(name)}</span>

<style>
  .tile {
    display: grid;
    place-items: center;
    flex: none;
    width: var(--size);
    height: var(--size);
    border-radius: min(calc(var(--size) * 0.26), var(--r-card));
    /* The hue at one lightness, so pastel and neon themes both give tiles that differ by colour alone. */
    background: light-dark(oklch(from var(--tone) 0.89 min(0.075, calc(c * 1.7)) h), oklch(from var(--tone) 0.37 min(0.085, calc(c * 1.9)) h));
    color: light-dark(oklch(from var(--tone) 0.42 min(0.13, calc(c * 1.7)) h), oklch(from var(--tone) 0.88 min(0.1, calc(c * 1.5)) h));
    font: 680 calc(var(--size) * 0.42) / 1 var(--font-ui);
  }
</style>
