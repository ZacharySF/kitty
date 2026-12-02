<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import { todayAgenda } from "./day.svelte";
  import { clock, directions, minutes, span, type DayEvent } from "./time";

  /** Countdown: the minutes until the next event as the big number, later events in nested sub-tiles. */
  let { id, revision, onview }: WidgetLookProps = $props();
  const agenda = todayAgenda(() => revision);
  /** What the big number is about: the next event, else the one under way. */
  const target = $derived(agenda.next ?? agenda.live);
  const left = $derived(target ? minutes(target === agenda.next ? target.from - agenda.now : target.to - agenda.now) : 0);
  /** Everything else today still to come (the one under way first), then, wide, what is done. */
  const later = $derived([...agenda.allDay, ...agenda.upcoming.filter((event) => event !== target)]);
  const sub = (event: DayEvent) => [event.allDay ? "All day" : clock(event.from), event.location].filter(Boolean).join("\u2002");
</script>

{#snippet subTile(event: DayEvent, done = false)}
  <li class="sub-tile" class:done style:--t={event.color}>
    <span class="when">{#if done}<Icon name="check" size={15} />{/if}{event.allDay ? "All day" : event === agenda.live ? "Now" : clock(event.from)}</span>
    <span class="name">{event.title}</span>
  </li>
{/snippet}

<Frame {id} {agenda} {onview} look="countdown">
  {#snippet children(size)}
    <div class="body" style:--t={target?.color}>
      <div class="hero">
        {#if !target}
          <p class="big">{agenda.timed.length ? "Done" : "Free"}</p>
          <p class="sub">
            {#if agenda.tomorrow}<strong>Tomorrow {clock(agenda.tomorrow.from)}</strong><span>{agenda.tomorrow.title}</span>
            {:else if agenda.allDay[0]}<strong>{agenda.allDay[0].title}</strong><span>All day</span>{/if}
          </p>
        {:else}
          <p class="big" role="timer" aria-label={target === agenda.next ? `${target.title} in ${span(target.from - agenda.now)}` : `${target.title}, ${span(target.to - agenda.now)} left`}>
            {#if target === agenda.next}
              <span class="unit pre">in</span>{#if left < 60}{left}<span class="unit">min</span>{:else}{Math.floor(left / 60)}<span class="unit">h</span>{#if left % 60}{left % 60}<span class="unit">m</span>{/if}{/if}
            {:else}
              {left}<span class="unit">min left</span>
            {/if}
          </p>
          <p class="sub"><strong>{target.title}</strong><span>{sub(target)}</span></p>
        {/if}
      </div>
      {#if size !== "s" && target}
        {#if target.url}
          <a class="go" href={target.url} target="_blank" rel="noopener noreferrer" aria-label={`Join ${target.title}`} title={`Join ${target.title}`}><Icon name="arrow" size={20} /></a>
        {:else if target.location}
          <a class="go" href={directions(target.location)} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${target.location}`} title={`Directions to ${target.location}`}><Icon name="location" size={20} /></a>
        {/if}
      {/if}
    </div>
    {#if size !== "s" && (later.length || (size === "l" && agenda.past.length))}
      <ol class="subs" aria-label="Later today">
        {#each later.slice(0, size === "l" ? 4 : 2) as event (event.id)}{@render subTile(event)}{/each}
        {#if size === "l"}
          {#each agenda.past.slice(-Math.max(0, 4 - later.length)) as event (event.id)}{@render subTile(event, true)}{/each}
        {/if}
      </ol>
    {/if}
  {/snippet}
</Frame>

<style>
  .body {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    min-width: 0;
  }
  .hero {
    flex: 1;
    display: grid;
    gap: 8px;
    min-width: 0;
  }
  p {
    margin: 0;
    color: var(--tile-ink, var(--ink));
  }
  .big {
    display: flex;
    align-items: baseline;
    gap: 4px;
    font-family: var(--tile-number-font, var(--font-code));
    font-weight: var(--tile-number-weight, 600);
    letter-spacing: var(--tile-number-tracking, -0.04em);
    font-size: 52px;
    line-height: 0.95;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .unit {
    margin-right: 4px;
    color: var(--tile-muted, var(--muted));
    font-family: var(--font-ui);
    font-size: 0.36em;
    font-weight: 500;
    letter-spacing: 0;
  }
  .pre {
    align-self: flex-start;
    margin-top: 0.2em;
  }
  .sub {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .sub strong,
  .sub span,
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sub strong {
    font-size: 15px;
    font-weight: 600;
  }
  .sub span {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .go {
    flex: none;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--t, var(--tile-accent));
    color: var(--solid-void);
  }
  .subs {
    margin: auto 0 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .sub-tile {
    display: grid;
    gap: 4px;
    min-width: 0;
    padding: 10px 12px;
    border-radius: var(--tile-inner-radius, 16px);
    background: var(--tile-well, color-mix(in srgb, var(--ink) 10%, transparent));
  }
  .when {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--tile-ink, var(--ink));
    font: 600 16px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .when::before {
    content: "";
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--t);
  }
  .done {
    background: none;
    box-shadow: inset 0 0 0 1px var(--tile-well, var(--hairline));
  }
  .done .when::before {
    display: none;
  }
  .name {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
  }
  @container (min-width: 340px) {
    .big {
      font-size: 64px;
    }
  }
  @container (min-width: 640px) {
    .big {
      font-size: 112px;
    }
    .sub strong {
      font-size: 20px;
    }
    .sub span {
      font-size: 14px;
    }
    .subs {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
</style>
