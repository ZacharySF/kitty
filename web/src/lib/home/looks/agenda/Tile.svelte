<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import { clock, glyph, isOver, when, type DayEvent } from "./time";

  /**
   * An event as a smart-home tile (the Event tiles look): its glyph in its calendar's colour,
   * title and start with its place. The lead tile (the event under way or next) is tinted
   * with its colour and says when; finished ones fade. `row` lays it out in one line.
   */
  let { event, now, lead = false, row = false }: { event: DayEvent; now: number; lead?: boolean; row?: boolean } = $props();
</script>

<li class="tile" class:lead class:row class:over={isOver(event, now)} style:--t={event.color}>
  <span class="top">
    <span class="glyph"><Icon name={glyph(event, now)} size={18} /></span>
    {#if lead && !row}<b>{when(event, now)}</b>{/if}
  </span>
  <span class="label">
    <strong>{event.title}</strong>
    <small>{lead && row ? when(event, now) : event.allDay ? "All day" : clock(event.from)}{#if event.location}&ensp;{event.location}{/if}</small>
  </span>
</li>

<style>
  .tile {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    min-height: 0;
    box-sizing: border-box;
    padding: 12px 14px;
    border-radius: var(--tile-inner-radius, 18px);
    background: var(--tile-well, color-mix(in srgb, var(--ink) 8%, transparent));
    color: var(--tile-ink, var(--ink));
  }
  .tile.lead {
    background: color-mix(in srgb, var(--t) 40%, var(--solid-void));
    color: var(--ink);
  }
  /* A finished event steps back: muted text (still AA), a faint glyph. */
  .tile.over strong {
    color: var(--tile-muted, var(--muted));
  }
  .tile.over .glyph {
    opacity: 0.6;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
  }
  .glyph {
    flex: none;
    display: grid;
    place-items: center;
    color: color-mix(in srgb, var(--t) 62%, var(--tile-ink, var(--ink)));
  }
  .lead .glyph {
    color: var(--ink);
  }
  b {
    font-size: var(--fs-label);
    font-weight: 600;
    white-space: nowrap;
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
    font-size: 14px;
    font-weight: 600;
    line-height: 1.25;
  }
  /* A standing tile has room for a second line of title. */
  .tile:not(.row) strong {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    white-space: normal;
  }
  small {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .lead small {
    color: color-mix(in srgb, var(--ink) 82%, transparent);
  }
  /* One line: the glyph beside the label, as a half tile's rows. */
  .row {
    flex-direction: row;
    align-items: center;
    justify-content: flex-start;
    gap: 10px;
    padding: 10px 12px;
  }
  .row .top {
    flex: none;
  }
</style>
