<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import { minuteClock } from "../week/calendar.svelte";
  import LookFrame from "../week/LookFrame.svelte";
  import { clockParts } from "../week/time";

  /**
   * The clock as giant bold digits (the Widget looks module's "Giant digits", after iOS
   * StandBy): the time as large as the tile allows, its colon pulsing slowly, the weekday in
   * the tile's colour above it (beside it on a wide tile) with the date.
   */
  let { id }: WidgetLookProps = $props();
  const clock = minuteClock();
  const parts = $derived(clockParts(new Date(clock.now)));
  const date = (options: Intl.DateTimeFormatOptions) => new Date(clock.now).toLocaleDateString([], options);
</script>

<LookFrame {id} title="Clock" quiet>
  <div class="layout">
    <p class="digits"><time datetime={new Date(clock.now).toISOString()}>{parts.hours}<span class="colon">:</span>{parts.minutes}{#if parts.period}<span class="period"> {parts.period}</span>{/if}</time></p>
    <p class="side">
      <b>{date({ weekday: "short" })}</b>
      <span>{date({ month: "short", day: "numeric" })}</span>
      {#if parts.period}<span class="am" aria-hidden="true">{parts.period}</span>{/if}
    </p>
  </div>
</LookFrame>

<style>
  .layout {
    flex: 1 1 auto;
    display: grid;
    grid-template-rows: auto 1fr;
    align-items: center;
  }
  .side {
    grid-row: 1;
    display: flex;
    align-items: baseline;
    gap: 6px;
    color: var(--tile-muted);
    font-size: 15px;
    font-weight: 600;
  }
  .side b {
    color: var(--tile-accent-ink);
    font-weight: 700;
  }
  .am {
    margin-left: auto;
  }
  .digits {
    grid-row: 2;
    font-family: var(--tile-number-font);
    font-size: clamp(48px, 30cqi, 84px);
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.05em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .colon {
    display: inline-block;
    margin: 0 -0.06em;
  }
  /* The period is in the side line; here it is only read out. */
  .period {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  @media (prefers-reduced-motion: no-preference) {
    :global(:root:not([data-motion="reduced"])) .colon {
      animation: pulse 2s steps(1) infinite;
    }
  }
  @keyframes pulse {
    50% {
      opacity: 0.3;
    }
  }
  @container (min-width: 360px) {
    .layout {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-rows: none;
      gap: 12px;
    }
    .digits {
      grid-row: 1;
      font-size: clamp(64px, 25cqi, 150px);
    }
    .side {
      grid-row: 1;
      align-self: stretch;
      display: grid;
      align-content: space-between;
      justify-items: end;
      font-size: 20px;
      line-height: 1.2;
    }
    .am {
      margin-left: 0;
      font-size: 15px;
    }
  }
</style>
