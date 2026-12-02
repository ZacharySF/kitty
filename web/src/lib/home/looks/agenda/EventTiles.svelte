<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Frame from "./Frame.svelte";
  import Free from "./Free.svelte";
  import Tile from "./Tile.svelte";
  import { todayAgenda } from "./day.svelte";
  import { pick } from "./time";

  /** Event tiles: each event a tonal tile, the one under way or next tinted in its calendar's colour, finished ones faded. */
  let { id, revision, onview }: WidgetLookProps = $props();
  const agenda = todayAgenda(() => revision);
  const lead = $derived(agenda.upcoming[0] ?? null);
  const free = $derived(!agenda.allDay.length && !agenda.upcoming.length);
</script>

<Frame {id} {agenda} {onview} look="event-tiles">
  {#snippet children(size)}
    {@const shown = pick(agenda, (size === "l" ? 6 : size === "m" ? 3 : 2) - (free ? 1 : 0))}
    <ol class="tiles" aria-label="Events">
      {#each shown as event (event.id)}<Tile {event} now={agenda.now} lead={event === lead} row={size === "s"} />{/each}
      {#if free}<Free {agenda} />{/if}
    </ol>
  {/snippet}
</Frame>

<style>
  .tiles {
    flex: 1;
    display: grid;
    grid-auto-rows: minmax(0, 1fr);
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  @container (min-width: 340px) {
    .tiles {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  @container (min-width: 640px) {
    .tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
