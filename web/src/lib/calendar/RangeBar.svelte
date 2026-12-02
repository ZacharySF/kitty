<script module lang="ts">
  export type CalendarView = "day" | "week" | "month" | "agenda" | "year" | "plan";
  export const VIEWS: { id: CalendarView; label: string; key: string }[] = [
    { id: "day", label: "Day", key: "D" },
    { id: "week", label: "Week", key: "W" },
    { id: "month", label: "Month", key: "M" },
    { id: "agenda", label: "Agenda", key: "A" },
    { id: "year", label: "Year", key: "Y" },
    { id: "plan", label: "Plan", key: "P" },
  ];
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * The calendar's one header row, a planner's: the way back to now and ‹ ›, the period as a large
   * title (its year lighter), then on the right the views as words, quiet tools, the add and ⋯.
   */
  let { heading, title, view, date, tools, add, more, onview, onstep, ontoday, ondate }: {
    /** The whole period ("Nov 30 – Dec 6, 2026"): the title's name. */
    heading: string;
    /** What the title shows: the period in semibold and its year after it ("Dec", "2026"). */
    title: { main: string; year: string };
    view: string;
    date: string;
    /** Quiet controls before the add (search, Ask Rika, full screen). */
    tools?: Snippet;
    /** The calendar's create control. */
    add?: Snippet;
    /** The ⋯ menu of rarer actions, always last in the row. */
    more?: Snippet;
    onview: (view: CalendarView) => void;
    onstep: (step: number) => void;
    ontoday: () => void;
    ondate: (date: string) => void;
  } = $props();
  const unit = $derived(view === "plan" ? "day" : view === "agenda" ? "period" : view);
  /** The way back to now, in the view's own unit: "This week" in the week view, "Today" in a day or the agenda. */
  const back = $derived(view === "week" ? "This week" : view === "month" ? "This month" : view === "year" ? "This year" : "Today");
  let picker = $state<HTMLInputElement>();
</script>

<div class="range-bar" role="toolbar" aria-label="Calendar range">
  <div class="step">
    <button class="today" title={`${back} (T)`} aria-keyshortcuts="T" onclick={ontoday}>{back}</button>
    <button class="chevron" aria-label={`Previous ${unit}`} title={`Previous ${unit} (J)`} aria-keyshortcuts="J" onclick={() => onstep(-1)}>‹</button>
    <button class="chevron" aria-label={`Next ${unit}`} title={`Next ${unit} (K)`} aria-keyshortcuts="K" onclick={() => onstep(1)}>›</button>
  </div>
  <h2>
    <button class="range" title="Go to date" aria-label={`${heading}. Go to date`} onclick={() => picker?.showPicker()}
      ><strong>{title.main}</strong>{#if title.year}<span>{title.year}</span>{/if}</button>
    <input bind:this={picker} class="picker" type="date" tabindex="-1" aria-hidden="true" value={date}
      onchange={(event) => ondate(event.currentTarget.value)} />
  </h2>
  <nav class="views" aria-label="Calendar view" data-page-tabs>
    {#each VIEWS as v (v.id)}
      <button aria-pressed={view === v.id} aria-keyshortcuts={v.key} title={`${v.label} (${v.key})`} onclick={() => onview(v.id)}>{v.label}</button>
    {/each}
  </nav>
  {#if tools}{@render tools()}{/if}
  {#if add}{@render add()}{/if}
  {#if more}{@render more()}{/if}
</div>

<style>
  .range-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }
  /* On a wide window the row stays one row: a long period (an agenda across New Year) ends in an ellipsis instead. */
  @media (min-width: 1400px) {
    .range-bar {
      flex-wrap: nowrap;
    }
  }
  h2 {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    margin: 0 0 0 10px;
  }
  /* The period: a planner's title, the month in semibold and its year lighter. */
  :global(:root body) .range-bar .range {
    max-width: 100%;
    padding: 0;
    overflow: hidden;
    border: 0;
    background: transparent;
    color: var(--ink);
    font: 400 24px/1.2 var(--font-ui);
    letter-spacing: -0.01em;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .range strong {
    font-weight: 600;
  }
  .range span {
    margin-left: 0.3em;
  }
  .picker {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }
  .step {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  :global(:root body) .range-bar .step button {
    height: var(--control-h);
    padding: 0 12px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
    background: transparent;
    color: var(--ink);
    font: 500 max(13px, var(--fs-control))/1 var(--font-ui);
  }
  :global(:root body) .range-bar .step .chevron {
    width: var(--control-h);
    padding: 0 0 2px;
    border-color: transparent;
    color: var(--muted);
    font-size: 20px;
  }
  :global(:root body) .range-bar .step button:hover {
    background: color-mix(in srgb, var(--ink) 7%, transparent);
    color: var(--ink);
  }
  /* The views: one outlined pill of words; the shown view is a soft wash, not a fill. */
  .views {
    display: inline-flex;
    align-items: stretch;
    gap: 2px;
    box-sizing: border-box;
    height: var(--control-h);
    padding: 2px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
  }
  :global(:root body) .range-bar .views button {
    height: auto;
    min-height: 0;
    margin: 0;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-control);
    background: transparent;
    color: var(--muted);
    font: 500 13px/1 var(--font-ui);
    white-space: nowrap;
  }
  :global(:root body) .range-bar .views button:hover {
    color: var(--ink);
  }
  :global(:root body) .range-bar .views button[aria-pressed="true"] {
    background: color-mix(in srgb, var(--ink) 10%, transparent);
    color: var(--ink);
  }
  :global(:root body) .range-bar button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
