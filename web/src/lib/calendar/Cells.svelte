<script lang="ts">
  import { fade } from "../dither";
  import { dateAt } from "./dates";
  import type { Item } from "./items";
  import type { Box, Sheet } from "./sheet";
  import { FAINT, toneOf, wordTone } from "./stage";

  /**
   * A month's days: each the week's page made small, without names. A day is pressed as a whole and opens its week;
   * pointing at it says what stands on it. Its things can still be carried to another day.
   */
  let { sheet, items, ratio, width, height, quiet, onday }: {
    sheet: Sheet;
    items: (day: string) => Item[];
    ratio: number;
    /** The page, whose edges what a day says stays inside. */
    width: number;
    height: number;
    /** Something is being carried: no day says anything. */
    quiet: boolean;
    onday: (day: string) => void;
  } = $props();
  const long = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const short = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
  const byDay = $derived.by(() => {
    const days = new Map<string, Box[]>(sheet.cells.map(({ day }) => [day, []]));
    for (const box of sheet.boxes) days.get(box.item.day)!.push(box);
    return days;
  });
  const more = $derived(new Map(sheet.more.map((one) => [one.day, one])));
  let told = $state<string | null>(null);
  const cell = $derived(quiet || !told ? undefined : sheet.cells.find((one) => one.day === told));
  const things = $derived(cell ? items(cell.day).filter((item) => !item.faint) : []);
  let wide = $state(0);
  let high = $state(0);
  /** Beside its day, on the side with room. */
  const place = $derived.by(() => {
    if (!cell) return { x: 0, y: 0 };
    const right = cell.x + cell.w + 2;
    return { x: Math.max(8, right + wide > width - 8 ? cell.x - wide - 10 : right), y: Math.max(8, Math.min(cell.y - 4, height - 66 - high)) };
  });
  const names = (day: string) => items(day).map((item) => [item.title, item.when].filter(Boolean).join(" ")).join(", ");
</script>

<div class="cells" class:pointed={!!cell} role="presentation" onpointerleave={() => (told = null)}>
  {#each sheet.cells as { day, x, y, w, h } (day)}
    {@const label = sheet.labels.find((one) => one.day === day)}{@const rest = more.get(day)}
    <button type="button" class="cell" class:told={cell?.day === day} data-date={day} aria-current={label?.tone === "ink" ? "date" : undefined}
      aria-label={[`Open the week of ${long.format(dateAt(day))}`, names(day)].filter(Boolean).join(": ")}
      style:left={`${x}px`} style:top={`${y}px`} style:width={`${w}px`} style:height={`${h}px`}
      onpointerenter={(event) => { if (event.pointerType !== "touch") told = day; }} onfocus={(event) => { if (event.currentTarget.matches(":focus-visible")) told = day; }} onblur={() => (told = null)}
      onclick={() => onday(day)}>
      <span class="date" class:today={label?.tone === "ink"}>{label?.text}</span>
      {#each byDay.get(day)! as box (box.item.key)}
        {#if box.look === "word"}
          <span class="word" style:left={`${box.x - x}px`} style:top={`${box.y - y}px`} style:color={`var(--${wordTone(box)})`} style:opacity={box.item.faint ? FAINT : undefined}>{box.words.name.join("\n")}</span>
        {:else}
          <i class="dots" class:faint={box.item.faint} data-event={box.item.faint ? undefined : box.item.of} style:left={`${box.x - x}px`} style:top={`${box.y - y}px`} style:width={`${box.w}px`} style:height={`${box.h}px`}
            style:background={box.solid >= box.h ? toneOf(box) : fade(box.h, box.solid, toneOf(box), ratio).css}></i>
        {/if}
      {/each}
      {#if rest}<span class="word count" style:left={`${rest.x - x}px`} style:top={`${rest.y - y}px`}>+{rest.count}</span>{/if}
    </button>
  {/each}
</div>
{#if cell && things.length}
  <div class="tip" bind:offsetWidth={wide} bind:offsetHeight={high} style:left={`${place.x}px`} style:top={`${place.y}px`} aria-hidden="true">
    <strong>{short.format(dateAt(cell.day))} {Number(cell.day.slice(8))}</strong>
    {#each things as item (item.key)}
      <p class:whole={item.from === null} class:done={item.done}>{#if item.from !== null}<i style:background={item.color}></i>{/if}<span>{item.title}</span>{#if item.when}<small>{item.when}</small>{/if}</p>
    {/each}
  </div>
{/if}

<style>
  .cell {
    position: absolute;
    padding: 0;
    border-radius: 0;
    background: none;
    font: 400 var(--thing-when) / calc(var(--thing-line) - 1px) var(--font-ui);
    text-align: left;
    touch-action: none;
    user-select: none;
  }
  .cell:focus-visible {
    outline: 1px solid var(--ink);
    outline-offset: 2px;
  }
  .date,
  .word {
    position: absolute;
    top: 0;
    color: var(--subtle);
    white-space: pre;
  }
  .date {
    left: 0;
    font-size: 13px;
    line-height: 17px;
  }
  .today {
    color: var(--ink);
    font-weight: 700;
  }
  .cell:hover .date {
    color: var(--ink);
  }
  .dots {
    position: absolute;
  }
  .faint {
    opacity: 0.55;
  }
  /* The day pointed at stays as it is, the others step back. */
  .pointed .cell:not(.told) .dots {
    opacity: 0.5;
  }
  .tip {
    position: absolute;
    z-index: 6;
    max-width: 320px;
    min-width: 188px;
    padding: 9px 12px 10px;
    border: 1px solid var(--hairline);
    border-radius: min(9px, var(--r-panel));
    background: var(--solid-panel);
    font-size: 13px;
    line-height: 20px;
    pointer-events: none;
  }
  .tip strong {
    display: block;
    margin-bottom: 3px;
  }
  .tip p {
    display: flex;
    align-items: center;
    gap: 9px;
    margin: 0;
    white-space: nowrap;
  }
  .tip i {
    flex: none;
    width: 8px;
    height: 8px;
  }
  .tip span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tip small {
    margin-left: auto;
    padding-left: 9px;
    color: var(--subtle);
    font-size: inherit;
  }
  .tip .whole {
    color: var(--muted);
  }
  .tip .done span {
    text-decoration: line-through;
  }
</style>
