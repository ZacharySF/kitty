<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import BigDate from "./BigDate.svelte";
  import Frame from "./Frame.svelte";
  import Month from "./Month.svelte";
  import Ring from "./Ring.svelte";
  import { todayAgenda } from "./day.svelte";
  import { clock, isOver, isLive, when, type DayEvent } from "./time";

  /** Date and month: the date huge beside the month, a ring for what is left today; wide, the day's events under them. */
  let { id, revision, onview }: WidgetLookProps = $props();
  const agenda = todayAgenda(() => revision);
  const lead = $derived(agenda.allDay[0] ?? agenda.upcoming[0] ?? null);
  /** A row's note: when, for the event under way or next; else its place. */
  const note = (event: DayEvent) => (isLive(event, agenda.now) || event === agenda.next ? when(event, agenda.now) : event.location);
</script>

{#snippet now()}
  <li class="now" aria-label={`Now, ${clock(agenda.now)}`}><span>{clock(agenda.now)}</span><i></i></li>
{/snippet}

<Frame {id} {agenda} {onview} look="date-month" heading={false}>
  {#snippet children(size)}
    {#if size === "s"}
      <BigDate today={agenda.today} stacked />
      {#if lead}
        <div class="lead" style:--t={lead.color}>
          <strong>{lead.title}</strong>
          <small>{lead.allDay ? "All day" : isLive(lead, agenda.now) ? when(lead, agenda.now) : `${clock(lead.from)}–${clock(lead.to)}`}</small>
        </div>
      {:else}
        <div class="lead quiet">
          <strong>{agenda.timed.length ? "Nothing left today" : "Nothing today"}</strong>
          {#if agenda.tomorrow}<small>Tomorrow {clock(agenda.tomorrow.from)}</small>{/if}
        </div>
      {/if}
    {:else}
      <div class="top">
        <div class="day">
          <BigDate today={agenda.today} />
          {#if agenda.timed.length}<Ring timed={agenda.timed} upcoming={agenda.upcoming} next={agenda.next} />{:else}<p class="free">Nothing today</p>{/if}
        </div>
        <Month today={agenda.today} />
      </div>
      {#if size === "l" && agenda.events?.length}
        <ol class="rows" aria-label="Events">
          {#each agenda.allDay as event (event.id)}
            <li class="row" style:--t={event.color}><time>All day</time><span class="bar"></span><strong>{event.title}</strong><small>{event.location}</small></li>
          {/each}
          {#each agenda.timed as event, index (event.id)}
            {#if index === agenda.lineAt}{@render now()}{/if}
            <li class="row" class:over={isOver(event, agenda.now)} style:--t={event.color}>
              <time>{clock(event.from)}</time><span class="bar"></span><strong>{event.title}</strong><small>{note(event)}</small>
            </li>
          {/each}
          {#if agenda.lineAt === agenda.timed.length && agenda.timed.length}{@render now()}{/if}
        </ol>
      {/if}
    {/if}
  {/snippet}
</Frame>

<style>
  .lead {
    margin-top: auto;
    display: grid;
    gap: 1px;
    min-width: 0;
    padding-left: 10px;
    border-left: 3px solid var(--t, var(--tile-well));
  }
  .lead strong,
  .lead small,
  .row strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  strong {
    font-size: 14.5px;
    font-weight: 600;
  }
  small {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .quiet strong {
    color: var(--tile-muted, var(--muted));
  }
  .top {
    display: grid;
    grid-template-columns: auto minmax(0, 300px);
    justify-content: start;
    gap: 18px;
    align-items: start;
  }
  .day {
    display: grid;
    align-content: space-between;
    gap: 14px;
    height: 100%;
    padding-right: 18px;
    border-right: 1px solid var(--hairline);
  }
  .free {
    margin: 0;
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-control);
  }
  .rows {
    display: grid;
    gap: 10px;
    margin: 0;
    padding: 14px 0 0;
    border-top: 1px solid var(--hairline);
    list-style: none;
  }
  .row {
    display: grid;
    grid-template-columns: 52px 4px minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px;
    min-height: 32px;
  }
  .row.over strong {
    color: var(--tile-muted, var(--muted));
    font-weight: 500;
  }
  .row.over .bar {
    opacity: 0.4;
  }
  time {
    color: var(--tile-muted, var(--muted));
    font-size: 14px;
    font-variant-numeric: tabular-nums;
  }
  .bar {
    align-self: stretch;
    border-radius: 2px;
    background: var(--t);
  }
  .row small {
    white-space: nowrap;
  }
  .now {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    height: 10px;
  }
  .now span {
    color: var(--tile-accent-ink, var(--accent));
    font-size: var(--fs-label);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .now i {
    height: 2px;
    border-radius: 1px;
    background: var(--tile-accent, var(--accent));
  }
</style>
