<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import BigDate from "./BigDate.svelte";
  import Frame from "./Frame.svelte";
  import Free from "./Free.svelte";
  import Month from "./Month.svelte";
  import Ring from "./Ring.svelte";
  import Tile from "./Tile.svelte";
  import { todayAgenda } from "./day.svelte";
  import { pick } from "./time";

  /** Date and tiles (the default): the huge date beside the month, then the day's events as tiles. */
  let { id, revision, onview }: WidgetLookProps = $props();
  const agenda = todayAgenda(() => revision);
  const lead = $derived(agenda.upcoming[0] ?? null);
  const free = $derived(!agenda.allDay.length && !agenda.upcoming.length);
</script>

<Frame {id} {agenda} {onview} look="date-tiles" heading={false}>
  {#snippet children(size)}
    {@const shown = pick(agenda, (size === "l" ? 4 : size === "m" ? 2 : 1) - (free ? 1 : 0))}
    <div class="body">
      <div class="day">
        <BigDate today={agenda.today} stacked={size === "s"} />
        {#if size !== "s" && agenda.timed.length}<Ring timed={agenda.timed} upcoming={agenda.upcoming} next={agenda.next} />{/if}
      </div>
      {#if size === "l"}<Month today={agenda.today} />{/if}
      <ol class="tiles" aria-label="Events">
        {#each shown as event (event.id)}<Tile {event} now={agenda.now} lead={event === lead} row={size === "s"} />{/each}
        {#if free}<Free {agenda} />{/if}
      </ol>
    </div>
  {/snippet}
</Frame>

<style>
  .body {
    flex: 1;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 14px;
    min-height: 0;
  }
  .day {
    display: grid;
    align-content: space-between;
    gap: 14px;
  }
  .tiles {
    display: grid;
    grid-auto-rows: minmax(0, 1fr);
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* A column's tile: the date and ring on the left, a hairline, two tiles. */
  @container (min-width: 340px) {
    .body {
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
      gap: 18px;
    }
    .day {
      padding-right: 18px;
      border-right: 1px solid var(--hairline);
    }
    .tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  /* Wide: the month between the date and four tiles. */
  @container (min-width: 640px) {
    .body {
      grid-template-columns: auto minmax(180px, 220px) minmax(0, 1fr);
    }
  }
</style>
