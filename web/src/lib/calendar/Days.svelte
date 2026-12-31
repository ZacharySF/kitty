<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Acts } from "./acts";
  import { dateAt } from "./dates";
  import { seenThrough, type Label, type Sheet } from "./sheet";
  import Thing from "./Thing.svelte";

  /** A day, a week, a month or a year at rest: sheet.ts says where everything stands. */
  let { sheet, acts, ratio, zone, empty, month, root = $bindable(), scroller = $bindable(), onday, onmonth, onscroll }: {
    sheet: Sheet;
    acts: Acts;
    ratio: number;
    /** The zone the page reads in, when it is not this computer's. */
    zone: string;
    /** The next date there is, for days with nothing on them. */
    empty: string;
    /** A month's days. */
    month: Snippet;
    root?: HTMLElement;
    /** What scrolls: the hours, or a month in a window too low for it. */
    scroller?: HTMLElement;
    onday: (day: string) => void;
    onmonth: (day: string) => void;
    onscroll: () => void;
  } = $props();
  const NAMES = { day: "Day calendar", week: "Week calendar", month: "Month calendar", year: "Year overview" };
  const long = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const hours = $derived(sheet.hours);
  const seen = $derived(seenThrough(sheet));
  /** Where what scrolls begins: at midnight, over the first hour the page is made for. */
  const begins = $derived(seen[0] - (hours?.over ?? 0));
  const scrolls = $derived(sheet.room < sheet.height);
  const above = $derived(hours ? sheet.labels.filter((label) => !label.timed) : []);
  const inside = $derived(hours ? sheet.labels.filter((label) => label.timed) : sheet.labels.filter((label) => label.look !== "date"));
</script>

{#snippet said({ name, text, tone }: Label)}{#if name}<small>{name}</small>{#if tone === "ink"}<b>{text}</b>{:else}{text}{/if}{:else}{text}{/if}{/snippet}
{#snippet name(label: Label, shift: number)}
  {@const style = `left:${label.x}px;top:${label.y - shift}px;color:var(--${label.tone})`}
  {#if !label.day || sheet.view === "day"}<span class={label.look} {style} data-hour={label.look === "hour" && label.key !== "now" ? label.key.slice(5) : undefined}>{@render said(label)}</span>
  {:else if sheet.view === "year" && label.look === "day"}<button type="button" class="day" {style} onclick={() => onmonth(label.day!)}>{label.text}</button>
  {:else}<button type="button" class={label.look} class:now={label.look === "tiny" && label.tone === "ink"} {style} tabindex={label.look === "tiny" ? -1 : undefined} data-date={label.day}
      aria-current={label.tone === "ink" ? "date" : undefined} aria-label={`Open ${long.format(dateAt(label.day))}`} onclick={() => onday(label.day!)}>{@render said(label)}</button>{/if}
{/snippet}
{#snippet rest(shift: number)}
  {#each sheet.more as { day, count, x, y } (day)}
    <button type="button" class="more" style={`left:${x}px;top:${y - shift}px`} aria-label={`${count} more on ${long.format(dateAt(day))}`} onclick={() => onday(day)}>+{count}</button>
  {/each}
{/snippet}

<div class="sheet" role="region" aria-label={NAMES[sheet.view]} bind:this={root}>
  {#if hours}
    {#if zone}<span class="hour zone">{zone}</span>{/if}
    {#each above as label (label.key)}{@render name(label, 0)}{/each}
    {#each sheet.boxes as box (box.item.key)}{#if !box.timed}<Thing {box} {acts} {ratio} />{/if}{/each}
    {@render rest(0)}
  {/if}
  <div class="part" class:scrolls bind:this={scroller} {onscroll} style:top={`${seen[0]}px`} style:height={`${seen[1] - seen[0]}px`}>
    {#if scrolls}<i class="long" style:height={`${sheet.height + seen[1] - seen[0] - sheet.room}px`}></i>{/if}
    {#each inside as label (label.key)}{@render name(label, begins)}{/each}
    {#if sheet.view === "month"}{@render month()}
    {:else}{#each sheet.boxes as box (box.item.key)}{#if box.timed}<Thing {box} {acts} {ratio} shift={begins} />{/if}{/each}{/if}
    {#if sheet.now}<i class="nowline" style={`left:${sheet.now.x}px;top:${sheet.now.y - begins}px;width:${sheet.now.w}px`}></i>{/if}
  </div>
  {#if sheet.bare && empty}<p class="empty" style:top={`${seen[0] + sheet.room / 2 - 20}px`}>{empty}</p>{/if}
</div>

<style>
  .sheet {
    position: absolute;
    inset: 0;
    /* A canvas knows no tabular figures, and the words are measured on one. */
    font-variant-numeric: normal;
  }
  .part {
    position: absolute;
    inset-inline: 0;
  }
  .scrolls {
    overflow: hidden auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  .long {
    display: block;
  }
  .day,
  .hour,
  .tiny,
  .more {
    position: absolute;
    padding: 0;
    border-radius: 0;
    background: none;
    font: 400 15px / 20px var(--font-ui);
    text-align: left;
    white-space: nowrap;
    user-select: none;
  }
  small {
    color: var(--subtle);
    font-size: inherit;
    white-space: pre;
  }
  button:hover small {
    color: inherit;
  }
  .hour {
    font-size: 13px;
    line-height: 16px;
  }
  .zone {
    top: 48px;
    left: var(--pad);
    color: var(--subtle);
  }
  .tiny {
    width: 24px;
    font-size: 13px;
  }
  .tiny.now {
    font-weight: 700;
  }
  .more {
    color: var(--subtle);
    font-size: var(--thing-when);
    line-height: var(--thing-line);
  }
  /* What is pressed is larger than what is seen. */
  button:is(.day, .tiny, .more)::after {
    content: "";
    position: absolute;
    inset: -3px -6px;
  }
  button:is(.day, .tiny, .more):hover {
    color: var(--ink) !important;
  }
  .nowline {
    position: absolute;
    z-index: 2;
    height: 1px;
    background: var(--ink);
    box-shadow: 0 0 0 2px var(--canvas);
    pointer-events: none;
  }
  .empty {
    position: absolute;
    inset-inline: 72px 16px;
    max-width: none;
    margin: 0;
    color: var(--subtle);
    font-size: 17px;
    line-height: 24px;
    text-align: center;
    pointer-events: none;
  }
</style>
