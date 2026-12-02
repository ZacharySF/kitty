<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import { todayAgenda } from "./day.svelte";
  import { clock, isOver, lineIndex, pick, when, type DayEvent } from "./time";

  /** Time pills: start times in tall pills, the one under way or next filled with its calendar's colour, a now-line between. */
  let { id, revision, onview }: WidgetLookProps = $props();
  const agenda = todayAgenda(() => revision);
  const lead = $derived(agenda.upcoming[0] ?? null);
  const start = (event: DayEvent) => (event.allDay ? "All day" : clock(event.from));
  /** A row's second line: when, for the lead; else until when; then its place. */
  const note = (event: DayEvent) => [event === lead ? when(event, agenda.now) : event.allDay ? "" : `until ${clock(event.to)}`, event.location].filter(Boolean).join("\u2002");
</script>

{#snippet now()}
  <li class="now" aria-label={`Now, ${clock(agenda.now)}`}><span>{clock(agenda.now)}</span><i></i></li>
{/snippet}

{#snippet row(event: DayEvent)}
  <li class="row" class:over={isOver(event, agenda.now)} style:--t={event.color}>
    <span class="time" class:on={event === lead}>{start(event)}</span>
    <span class="what"><strong>{event.title}</strong><small>{note(event)}</small></span>
  </li>
{/snippet}

<Frame {id} {agenda} {onview} look="time-pills">
  {#snippet children(size)}
    {#if !agenda.allDay.length && !lead}
      <div class="free">
        <span class="time big quiet">Free</span>
        {#if agenda.tomorrow}
          <div class="row tomorrow">
            <span class="time">{clock(agenda.tomorrow.from)}</span>
            <span class="what"><strong>Tomorrow</strong><small>{agenda.tomorrow.title}</small></span>
          </div>
        {/if}
      </div>
    {:else if size === "s"}
      {@const [first, second] = pick(agenda, 2)}
      <div class="hero" style:--t={first.color}>
        <span class="time big" class:on={first === lead}>{start(first)}</span>
        <span class="what"><strong>{first.title}</strong><small>{note(first)}</small></span>
      </div>
      {#if second}
        <div class="row mini">
          <span class="time">{start(second)}</span>
          <span class="what"><strong>{second.title}</strong></span>
        </div>
      {/if}
    {:else}
      {@const rows = size === "m" ? pick(agenda, 2) : [...agenda.allDay, ...agenda.timed]}
      {@const line = lineIndex(rows, agenda.now)}
      <ol class="rows" aria-label="Events">
        {#each rows as event, index (event.id)}
          {#if index === line}{@render now()}{/if}
          {@render row(event)}
        {/each}
        {#if line === rows.length}{@render now()}{/if}
      </ol>
    {/if}
  {/snippet}
</Frame>

<style>
  .rows {
    display: grid;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }
  .over strong {
    color: var(--tile-muted, var(--muted));
  }
  .over .time {
    background: none;
    box-shadow: inset 0 0 0 1px var(--tile-well, var(--hairline));
    color: var(--tile-muted, var(--muted));
  }
  .time {
    flex: none;
    display: grid;
    place-items: center;
    width: 92px;
    height: 54px;
    border-radius: 999px;
    background: var(--tile-well, color-mix(in srgb, var(--ink) 10%, transparent));
    color: var(--tile-ink, var(--ink));
    font-family: var(--tile-number-font, var(--font-code));
    font-weight: 500;
    font-size: 20px;
    line-height: 1;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .time.on {
    background: color-mix(in srgb, var(--t) 40%, var(--solid-void));
    color: var(--ink);
    font-weight: 700;
  }
  .what {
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
    font-size: 15px;
    font-weight: 600;
    line-height: 1.25;
  }
  small {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .now {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 14px;
  }
  .now span {
    flex: none;
    width: 92px;
    color: var(--tile-accent-ink, var(--accent));
    font: 600 var(--fs-label) var(--font-code);
    text-align: center;
  }
  .now i {
    flex: 1;
    position: relative;
    height: 2px;
    border-radius: 1px;
    background: var(--tile-accent, var(--accent));
  }
  .now i::before {
    content: "";
    position: absolute;
    left: -4px;
    top: -3px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: inherit;
  }
  /* Half a tile: one big pill for what is next, one line after it. */
  .hero {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .time.big {
    width: 100%;
    height: 60px;
    font-size: 28px;
  }
  .time.quiet {
    color: var(--tile-muted, var(--muted));
    font: 600 22px var(--font-ui);
  }
  .mini {
    margin-top: auto;
    gap: 10px;
  }
  .mini .time,
  .tomorrow .time {
    width: 64px;
    height: 30px;
    font-size: 13px;
  }
  .mini strong {
    color: var(--tile-muted, var(--muted));
    font-size: 13px;
    font-weight: 500;
  }
  .free {
    display: grid;
    gap: 12px;
  }
  .tomorrow {
    gap: 10px;
  }
  @container (min-width: 640px) {
    .rows {
      gap: 14px;
    }
    .rows .time {
      width: 108px;
      height: 62px;
      font-size: 24px;
    }
    .now span {
      width: 108px;
    }
  }
</style>
