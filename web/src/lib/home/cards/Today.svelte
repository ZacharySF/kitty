<script lang="ts">
  import { instant, midnight } from "../../upNext";
  import { upNext } from "../../upNext.svelte";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** Today's events, what is on now marked; with none left, the next day that has one. */
  let { card, rows, onview }: CardProps = $props();
  const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const calendars = $derived(upNext.sources.calendar?.calendars ?? []);
  const events = $derived((upNext.sources.calendar?.events ?? []).map((event) => ({ ...event, at: instant(event.start), to: instant(event.end ?? event.start) })).sort((a, b) => a.at - b.at));
  const tomorrow = $derived(midnight(midnight(upNext.now) + 30 * 3_600_000));
  const today = $derived(events.filter((event) => event.at < tomorrow && (event.all_day || event.to >= upNext.now)));
  const fits = $derived(today.length > rows ? rows - 1 : rows);
  const later = $derived(events.find((event) => event.at >= tomorrow));
  const date = $derived(new Date(upNext.now).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }));
  /** A calendar's own colour, or the theme's slot it names ("c2"). */
  const colour = (id: string) => {
    const picked = calendars.find((item) => item.id === id)?.color ?? "";
    return /^c[1-6]$/.test(picked) ? `var(--${picked})` : picked || "var(--accent)";
  };
</script>

<HomeCard {card} note={date} error={upNext.loaded ? "" : upNext.error} onopen={() => onview("calendar")}>
  {#if today.length}
    <ul>
      {#each today.slice(0, fits) as event (`${event.id}:${event.occurrence ?? event.start}`)}
        <li class:now={!event.all_day && event.at <= upNext.now}>
          <i style:background={colour(event.calendar_id)}></i><span class="name">{event.title}</span>
          <small>{event.all_day ? "All day" : event.at <= upNext.now ? `until ${time(event.to)}` : time(event.at)}</small>
        </li>
      {/each}
    </ul>
    {#if today.length > fits}<small>{today.length - fits} more</small>{/if}
  {:else if upNext.loaded}
    <p class="muted">Nothing left today.</p>
    {#if later}<ul><li><i style:background={colour(later.calendar_id)}></i><span class="name">{later.title}</span>
      <small>{new Date(later.at).toLocaleDateString([], { weekday: "short" })}{later.all_day ? "" : ` ${time(later.at)}`}</small></li></ul>{/if}
  {/if}
</HomeCard>

<style>
  i {
    flex: none;
    width: 3px;
    height: 16px;
    border-radius: 2px;
  }
  .now .name {
    font-weight: 600;
  }
</style>
