<script lang="ts">
  import { itemPaint, subjectOf } from "../calendar/palette";
  import type { Found } from "../finding.svelte";
  import { upNext } from "../upNext.svelte";
  import { dayWords } from "./meaning";

  /** What the search found for the words in the line: a dot in its colour, its name, and the day it is on or what it is. */
  let { rows, today, onpick, onleave }: {
    rows: readonly Found[];
    today: string;
    onpick: (row: Found) => void;
    /** Up from the first one, or Escape: back to the line. */
    onleave: () => void;
  } = $props();
  let list = $state<HTMLElement>();
  export const focus = () => list?.querySelector<HTMLElement>("button")?.focus();
  const colour = ({ paint }: Found) => {
    const { calendars = [], subjects = [] } = upNext.sources.calendar ?? {};
    if (!paint) return "var(--subtle)";
    const { calendar_id, subject_id, color } = paint;
    return calendar_id ? itemPaint({ calendar_id, subject_id, color }, calendars, subjects).color : subjectOf({ subject_id }, subjects)?.color ?? "var(--subtle)";
  };
  function key(event: KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); onleave(); return; }
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    const all = [...list!.querySelectorAll<HTMLElement>("button")], at = all.indexOf(event.target as HTMLElement) + by;
    if (at < 0) onleave();
    else all[at]?.focus();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the arrows walk its buttons) -->
<ul bind:this={list} aria-label="Found" data-on-art onkeydown={key}>
  {#each rows as row (row.id)}
    <li><button type="button" onclick={() => onpick(row)}><i style:background={colour(row)}></i><b>{row.label}</b><span>{row.day ? dayWords(row.day, today) : row.meta}</span></button></li>
  {/each}
</ul>

<style>
  ul {
    width: fit-content;
    max-width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  button {
    display: flex;
    align-items: baseline;
    gap: 14px;
    max-width: 100%;
    padding: 5px 0;
    background: none;
    color: var(--ink);
    font: 400 20px / 28px var(--font-ui);
    white-space: nowrap;
    animation: come 700ms ease;
  }
  i {
    align-self: center;
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
  }
  b,
  span {
    min-width: 0;
    overflow: hidden;
    font-weight: 400;
    text-overflow: ellipsis;
  }
  span {
    flex: 0 10 auto;
    color: var(--muted);
    font-size: 17px;
  }
  button:is(:hover, :focus-visible) span {
    color: var(--ink);
  }
  @keyframes come {
    from { opacity: 0; }
  }
</style>
