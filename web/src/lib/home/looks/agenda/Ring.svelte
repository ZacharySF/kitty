<script lang="ts">
  import { clock, type DayEvent } from "./time";

  /** How much of today's timed events is left: a ring filled as far as the day is done, the count left and what comes next. */
  let { timed, upcoming, next }: { timed: DayEvent[]; upcoming: DayEvent[]; next: DayEvent | null } = $props();
  const R = 15;
  const C = 2 * Math.PI * R;
  const done = $derived(timed.length ? 1 - upcoming.length / timed.length : 0);
</script>

<div class="ring">
  <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
    <circle cx="20" cy="20" r={R} class="track" />
    {#if done > 0}<circle cx="20" cy="20" r={R} class="fill" stroke-dasharray={`${C * done} ${C}`} transform="rotate(-90 20 20)" />{/if}
  </svg>
  <span class="label">
    <b>{upcoming.length ? `${upcoming.length} left` : "All done"}</b>
    {#if next}<small>Next {clock(next.from)}</small>{:else if upcoming[0]}<small>Until {clock(upcoming[0].to)}</small>{/if}
  </span>
</div>

<style>
  .ring {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  svg {
    flex: none;
  }
  circle {
    fill: none;
    stroke-width: 5;
  }
  .track {
    stroke: var(--tile-well, color-mix(in srgb, var(--ink) 12%, transparent));
  }
  .fill {
    stroke: var(--tile-accent, var(--accent));
    stroke-linecap: round;
  }
  .label {
    display: grid;
    min-width: 0;
  }
  b {
    color: var(--tile-accent-ink, var(--accent));
    font-size: 15px;
    font-weight: 700;
    white-space: nowrap;
  }
  small {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
