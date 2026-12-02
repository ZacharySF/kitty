<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import { todayAgenda } from "./day.svelte";
  import { clock, directions, glyph, isOver, lineIndex, pick, when, type DayEvent } from "./time";

  /** Pill rows: one soft pill per event, its glyph, two lines and a round action at its end: join, directions, or a tick once done. */
  let { id, revision, onview }: WidgetLookProps = $props();
  const agenda = todayAgenda(() => revision);
  const lead = $derived(agenda.upcoming[0] ?? null);
  const second = (event: DayEvent) => [event.allDay ? "All day" : clock(event.from), event === lead ? when(event, agenda.now) : event.location].filter(Boolean).join("\u2002");
</script>

{#snippet now()}
  <li class="now" aria-label={`Now, ${clock(agenda.now)}`}></li>
{/snippet}

{#snippet pill(event: DayEvent)}
  {@const over = isOver(event, agenda.now)}
  <li class="capsule" class:over class:lead={event === lead}>
    <span class="glyph"><Icon name={glyph(event, agenda.now)} size={22} /></span>
    <span class="what"><strong>{event.title}</strong><small>{second(event)}</small></span>
    {#if over}
      <span class="act filled"><Icon name="check" size={18} /><span class="sr-only">Done</span></span>
    {:else if event.url}
      <a class="act" class:filled={event === lead} href={event.url} target="_blank" rel="noopener noreferrer" aria-label={`Join ${event.title}`} title={`Join ${event.title}`}><Icon name="arrow" size={18} /></a>
    {:else if event.location}
      <a class="act" class:filled={event === lead} href={directions(event.location)} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${event.location}`} title={`Directions to ${event.location}`}><Icon name="location" size={18} /></a>
    {/if}
  </li>
{/snippet}

<Frame {id} {agenda} {onview} look="pill-rows">
  {#snippet children(size)}
    {#if !agenda.allDay.length && !lead}
      <ul class="rows">
        <li class="capsule">
          <span class="glyph"><Icon name="moon" size={22} /></span>
          <span class="what"><strong>{agenda.timed.length ? "Nothing left today" : "Free today"}</strong></span>
        </li>
        {#if agenda.tomorrow}
          <li class="capsule over">
            <span class="glyph"><Icon name="today" size={22} /></span>
            <span class="what"><strong>{agenda.tomorrow.title}</strong><small>Tomorrow {clock(agenda.tomorrow.from)}</small></span>
          </li>
        {/if}
      </ul>
    {:else}
      {@const rows = size === "l" ? [...agenda.allDay, ...agenda.timed] : pick(agenda, 2)}
      {@const line = lineIndex(rows, agenda.now)}
      <ol class="rows" aria-label="Events">
        {#each rows as event, index (event.id)}
          {#if index === line}{@render now()}{/if}
          {@render pill(event)}
        {/each}
        {#if line === rows.length}{@render now()}{/if}
      </ol>
    {/if}
  {/snippet}
</Frame>

<style>
  .rows {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .capsule {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    height: 56px;
    padding: 0 8px 0 14px;
    border-radius: 999px;
    background: var(--tile-well-hi, color-mix(in srgb, var(--ink) 16%, transparent));
  }
  .capsule.over {
    background: none;
    box-shadow: inset 0 0 0 1px var(--tile-well-hi, var(--hairline));
  }
  .capsule.over strong {
    color: var(--tile-muted, var(--muted));
  }
  .capsule.over .glyph {
    opacity: 0.6;
  }
  .glyph {
    flex: none;
    display: none;
    place-items: center;
    color: var(--tile-accent-ink, var(--accent));
  }
  .what {
    flex: 1;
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
  }
  small {
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .lead small {
    color: var(--tile-ink, var(--ink));
    font-weight: 600;
  }
  .act {
    flex: none;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.5px var(--tile-accent-ink, var(--accent));
    color: var(--tile-accent-ink, var(--accent));
  }
  .act.filled {
    background: var(--tile-accent, var(--accent));
    box-shadow: none;
    color: var(--tile-on-accent, var(--solid-void));
  }
  .now {
    height: 2px;
    margin: 0 10px;
    border-radius: 1px;
    background: var(--tile-accent, var(--accent));
  }
  @container (min-width: 340px) {
    .capsule {
      height: 64px;
      gap: 14px;
      padding: 0 10px 0 18px;
    }
    .glyph {
      display: grid;
    }
    .act {
      width: 44px;
      height: 44px;
    }
  }
  @container (min-width: 640px) {
    .rows {
      gap: 10px;
    }
    .capsule {
      height: 72px;
    }
    strong {
      font-size: 16px;
    }
  }
</style>
