<script lang="ts">
  import { inLanes, wallParts } from "../calendar/dates";
  import { itemsByDay, type Item } from "../calendar/items";
  import { hexOf, itemPaint, onBand, subjectOf } from "../calendar/palette";
  import type { CalendarEvent, CalendarTask } from "../calendar/types";
  import { fade } from "../dither";
  import { currentTheme } from "../themes";
  import { getTheme } from "../themes/catalog";
  import type { Peek } from "./hand.svelte";

  /** The calendar's day an underlined date became an entry on: it comes in at the right edge, and goes again by itself. */
  let { peek, height }: { peek: Peek | null; height: number } = $props();
  const TOP = 96, HOUR = 68, FOOT = 60;
  /** The day stays while it slides out. */
  let last = $state.raw<Peek | null>(null), came = $state(false);
  $effect(() => {
    if (!peek) { came = false; return; }
    last = peek;
    // Set beside the page first, so that it slides.
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => (came = true)));
    return () => cancelAnimationFrame(frame);
  });
  const theme = getTheme(currentTheme());
  const colorOf = ({ data }: Peek["records"]) => (thing: CalendarEvent | CalendarTask) => "start" in thing ? hexOf(itemPaint(thing, data.calendars, data.subjects).color, theme.graph) : subjectOf(thing, data.subjects)?.color ?? theme.roles.dim;
  const shown = $derived.by(() => {
    if (!last) return null;
    const { day, records, zone, item } = last, { date, time } = wallParts(new Date().toISOString(), zone);
    const items = itemsByDay({ events: records.data.events, tasks: records.tasks, zone, now: `${date}T${time}`, color: colorOf(records) }).get(day) ?? [];
    const own = items.find(({ of }) => of.includes(item)), hours = Math.max(3, Math.floor((height - TOP - FOOT) / HOUR));
    // From nine on, unless the entry is earlier or later than that reaches.
    const from = own?.from ?? null, first = from === null ? 9 : Math.max(0, Math.min(24 - hours, from < 9 * 60 ? Math.floor(from / 60) : Math.max(9, Math.ceil((own!.to ?? from + 30) / 60) - hours)));
    const at = (minute: number) => TOP + (minute / 60 - first) * HOUR, end = first + hours, room = (one: Item) => one.to ?? one.from! + 30;
    const timed = items.filter((one) => one.from !== null && one.from < end * 60 && room(one) > first * 60);
    const bands = inLanes(timed.map((one) => ({ one, start: one.from!, end: room(one), column: 0, columns: 1 })), () => 30);
    return {
      title: new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", day: "numeric", timeZone: "UTC" }).replace(/^(\d+) (\w+)$/, "$2 $1"),
      hours: Array.from({ length: hours + 1 }, (_, i) => ({ text: `${((first + i + 11) % 12) + 1}`, y: TOP + i * HOUR })),
      whole: items.filter((one) => one.from === null),
      bands: bands.map(({ one, column, columns }) => { const y = Math.max(TOP, at(one.from!)), high = Math.min(at(end * 60), at(room(one))) - y - 1; return { one, y, high, left: 42 + (136 / columns) * column, wide: 136 / columns - (columns > 1 ? 2 : 0) }; }),
    };
  });
</script>

{#if shown}
  <aside class="day" class:in={came} aria-hidden="true">
    <h3>{shown.title}</h3>
    {#each shown.whole.slice(0, 2) as one, i (one.key)}<p style:top={`${52 + i * 19}px`} style:color={one.color}>{one.title}</p>{/each}
    {#each shown.hours as hour (hour.y)}<span style:top={`${hour.y}px`}>{hour.text}</span>{/each}
    {#each shown.bands as { one, y, high, left, wide } (one.key)}
      <div style:top={`${y}px`} style:height={`${high}px`} style:left={`${left}px`} style:width={`${wide}px`} style:color={onBand(one.color)}
        style:background={`linear-gradient(${one.color} 0 0) 0 0 / 100% ${Math.min(26, high)}px no-repeat, ${fade(high, Math.min(26, high), one.color).css}`}>{one.title}</div>
    {/each}
  </aside>
{/if}
<p class="sr-only" role="status">{peek && shown ? `In the calendar on ${shown.title}` : ""}</p>

<style>
  .day { position: absolute; top: 0; right: 76px; z-index: 2; width: 178px; height: 100%; translate: 280px 0; transition: translate 360ms cubic-bezier(0.2, 0.7, 0.2, 1), visibility 0s 360ms; visibility: hidden; pointer-events: none; font-variant-numeric: tabular-nums; }
  .day.in { translate: 0 0; visibility: visible; transition-delay: 0s; }
  h3 { position: absolute; top: 30px; left: 42px; margin: 0; font-size: 15px; font-weight: 700; line-height: 20px; }
  span { position: absolute; left: 0; width: 28px; translate: 0 -50%; color: var(--subtle); font-size: 12px; text-align: right; }
  p:not(.sr-only) { position: absolute; left: 42px; width: 136px; margin: 0; overflow: hidden; font-size: 15px; line-height: 19px; text-overflow: ellipsis; white-space: nowrap; }
  div { position: absolute; padding: 3px 9px 0; overflow: hidden; font-size: 15px; line-height: 20px; }
  @media (prefers-reduced-motion: reduce) { .day { transition: none; } }
  :global(:root[data-motion="reduced"]) .day { transition: none; }
</style>
