<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { TodayAgenda } from "./day.svelte";
  import { clock } from "./time";

  /** The tile for a day with nothing (left) on it, with tomorrow's first event once it is read. */
  let { agenda }: { agenda: TodayAgenda } = $props();
</script>

<li class="free">
  <Icon name="moon" size={18} />
  <span class="label">
    <strong>{agenda.timed.length ? "Nothing left today" : "Free today"}</strong>
    {#if agenda.tomorrow}<small>Tomorrow {clock(agenda.tomorrow.from)}&ensp;{agenda.tomorrow.title}</small>{/if}
  </span>
</li>

<style>
  .free {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    box-sizing: border-box;
    padding: 12px 14px;
    border-radius: var(--tile-inner-radius, 18px);
    box-shadow: inset 0 0 0 1px var(--tile-well, var(--hairline));
    color: color-mix(in srgb, var(--tile-accent, var(--accent)) 60%, var(--tile-ink, var(--ink)));
  }
  .label {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  strong,
  small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  strong {
    color: var(--tile-ink, var(--ink));
    font-size: 14px;
    font-weight: 600;
  }
  small {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
</style>
