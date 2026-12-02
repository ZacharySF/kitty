<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import { todayAgenda } from "./day.svelte";
  import { along, clock, daySpan, glyph, isOver, when, type DayEvent } from "./time";

  /** The day as one bar: a block per event along the day, a tick at now, what is left as the big number. */
  let { id, revision, onview }: WidgetLookProps = $props();
  const agenda = todayAgenda(() => revision);
  const range = $derived(daySpan(agenda.today, agenda.timed));
  const lead = $derived(agenda.upcoming[0] ?? agenda.allDay[0] ?? null);
  const HOUR = 3_600_000;
  /** Hour marks under the bar, every two hours (three on a long day). */
  const hours = $derived.by(() => {
    const first = (range.from - agenda.today) / HOUR;
    const last = (range.to - agenda.today) / HOUR;
    const step = last - first > 14 ? 3 : 2;
    return Array.from({ length: Math.floor((last - first) / step) + 1 }, (_, index) => first + index * step);
  });
  const times = (event: DayEvent) => (event.allDay ? "All day" : `${clock(event.from)}–${clock(event.to)}`);
  const count = $derived(agenda.upcoming.length ? `${agenda.upcoming.length} left` : agenda.timed.length ? "Done" : "Free");
</script>

<Frame {id} {agenda} {onview} look="day-bar" heading={false}>
  {#snippet children(size)}
    <div class="top">
      <span class="date">{new Date(agenda.today).toLocaleDateString([], size === "s" ? { weekday: "short" } : { weekday: "short", day: "numeric", month: "short" })}</span>
      <span class="count">{count}</span>
    </div>
    <div class="track" role="img" aria-label={agenda.timed.length ? `${agenda.timed.length} events today, now ${clock(agenda.now)}` : "Nothing timed today"}>
      {#each agenda.timed as event (event.id)}
        <span class="block" class:over={isOver(event, agenda.now)} style:--t={event.color} style:left={`${along(range, event.from)}%`} style:width={`${along(range, event.to) - along(range, event.from)}%`}></span>
      {/each}
      {#if agenda.now >= range.from && agenda.now <= range.to}<span class="tick" style:left={`${along(range, agenda.now)}%`}></span>{/if}
    </div>
    {#if size !== "s"}
      <div class="hours" aria-hidden="true">
        {#each hours as hour (hour)}<span style:left={`${along(range, agenda.today + hour * HOUR)}%`}>{hour % 24}</span>{/each}
      </div>
    {/if}
    {#if !lead}
      <div class="next">
        <strong>{agenda.timed.length ? "Nothing left today" : "Nothing today"}</strong>
        {#if agenda.tomorrow}<small>Tomorrow {clock(agenda.tomorrow.from)}{#if size !== "s"}&ensp;{agenda.tomorrow.title}{/if}</small>{/if}
      </div>
    {:else if size === "l"}
      <ul>
        {#each [...agenda.allDay, ...agenda.timed] as event (event.id)}
          {@const over = isOver(event, agenda.now)}
          <li class:over>
            <span class="icon" style:--t={event.color}><Icon name={glyph(event, agenda.now)} size={17} /></span>
            <span class="what"><strong>{event.title}</strong><small>{times(event)}{#if event.location}&ensp;{event.location}{/if}</small></span>
            {#if event === lead}<b class="in">{when(event, agenda.now)}</b>{:else if over}<small>Done</small>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <div class="next">
        <span class="line"><strong>{lead.title}</strong>{#if size === "m"}<b class="in">{when(lead, agenda.now)}</b>{/if}</span>
        {#if size === "s"}<b class="in">{when(lead, agenda.now)}</b>{:else}<small>{times(lead)}{#if lead.location}&ensp;{lead.location}{/if}</small>{/if}
      </div>
    {/if}
  {/snippet}
</Frame>

<style>
  .top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .date {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-subheading);
    font-weight: 600;
  }
  .count {
    color: var(--tile-accent-ink, var(--accent));
    font-family: var(--tile-number-font, var(--font-code));
    font-weight: var(--tile-number-weight, 700);
    letter-spacing: var(--tile-number-tracking, -0.02em);
    font-size: 26px;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .track {
    position: relative;
    height: 34px;
    border-radius: 10px;
    background: var(--tile-well, color-mix(in srgb, var(--ink) 10%, transparent));
  }
  .block {
    position: absolute;
    top: 0;
    bottom: 0;
    min-width: 4px;
    border-radius: 7px;
    background: var(--t);
  }
  .block.over {
    opacity: 0.35;
  }
  .tick {
    position: absolute;
    top: -5px;
    bottom: -5px;
    width: 3px;
    margin-left: -1.5px;
    border-radius: 2px;
    background: var(--tile-ink, var(--ink));
  }
  .hours {
    position: relative;
    height: 12px;
    margin-top: -6px;
  }
  .hours span {
    position: absolute;
    transform: translateX(-50%);
    color: var(--tile-muted, var(--muted));
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .hours span:first-child {
    transform: none;
  }
  .hours span:last-child {
    transform: translateX(-100%);
  }
  .next {
    margin-top: auto;
    display: grid;
    gap: 3px;
    min-width: 0;
  }
  .line {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }
  strong,
  small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  strong {
    min-width: 0;
    font-size: 16px;
    font-weight: 600;
  }
  .next > strong,
  .line strong {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    white-space: normal;
    line-height: 1.25;
  }
  small {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .in {
    flex: none;
    margin-left: auto;
    color: var(--tile-ink, var(--ink));
    font-size: 14px;
    font-weight: 700;
    white-space: nowrap;
  }
  .next > .in {
    margin-left: 0;
  }
  ul {
    display: grid;
    gap: 14px;
    margin: 6px 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  li.over strong {
    color: var(--tile-muted, var(--muted));
  }
  li.over .icon {
    opacity: 0.45;
  }
  .icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: var(--t);
    color: var(--solid-void);
  }
  .what {
    flex: 1;
    display: grid;
    gap: 1px;
    min-width: 0;
  }
  @container (min-width: 340px) {
    .track {
      height: 44px;
    }
  }
  @container (min-width: 640px) {
    .count {
      font-size: 34px;
    }
    .track {
      height: 52px;
      border-radius: 14px;
    }
  }
</style>
