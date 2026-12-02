<script lang="ts" module>
  /** A Today look's size class, by its width: a half tile or the chat rail, a column's tile, a wide tile. */
  export type Size = "s" | "m" | "l";
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type { View } from "../../../workspace";
  import type { TodayAgenda } from "./day.svelte";

  /**
   * The frame every Today look shares: the region named "Today", its heading (shown with the date
   * on its right, or kept for screen readers when the look's own date stands for it), the press
   * that opens the calendar from anywhere on the tile, and the note while the day loads or fails.
   * `children` draws the day once it is read, at the look's size class.
   */
  let {
    id,
    agenda,
    onview,
    look,
    heading = true,
    children,
  }: {
    id: string;
    agenda: TodayAgenda;
    onview?: (view: View) => unknown;
    /** The look's id, for its own styles and tests. */
    look: string;
    heading?: boolean;
    children: Snippet<[Size]>;
  } = $props();

  let width = $state(0);
  const size = $derived<Size>(width < 340 ? "s" : width < 640 ? "m" : "l");
  const date = (options: Intl.DateTimeFormatOptions) => new Date(agenda.today).toLocaleDateString([], options);
</script>

<section class="home-widget agenda-look" data-look={look} data-size={size} aria-labelledby={id} bind:clientWidth={width}>
  {#if heading}
    <header class="head">
      <h3 {id}>Today</h3>
      <span class="meta">{size === "s" ? date({ weekday: "short", day: "numeric" }) : date({ weekday: "short", day: "numeric", month: "short" })}</span>
    </header>
  {:else}
    <h3 {id} class="sr-only">Today</h3>
  {/if}
  <button type="button" class="open" aria-label="Open the calendar" title="Open the calendar" onclick={() => onview?.("calendar")}></button>
  {#if agenda.error}
    <p class="status" role="alert">{agenda.error}</p>
  {:else if !agenda.events}
    <p class="status" role="status">Reading today's calendar…</p>
  {:else}
    {@render children(size)}
  {/if}
</section>

<style>
  .agenda-look {
    position: relative;
    container-type: inline-size;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    color: var(--tile-ink, var(--ink));
    font-family: var(--font-ui);
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-height: 24px;
  }
  h3 {
    margin: 0;
    color: var(--tile-title-ink, var(--tile-ink, var(--ink)));
    font: var(--tile-title-font, 600 var(--fs-subheading) / 1.2 var(--font-ui));
  }
  .meta {
    margin-left: auto;
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  /* The whole tile opens the calendar; what a look puts inside stays above this press. */
  .open {
    position: absolute;
    inset: calc(var(--tile-pad, 0px) * -1);
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: var(--tile-radius, var(--r-item));
    background: none;
    cursor: pointer;
  }
  .agenda-look > :global(:not(.open, h3, .head)) {
    pointer-events: none;
  }
  .agenda-look :global(:is(a, button):not(.open)) {
    position: relative;
    z-index: 1;
    pointer-events: auto;
  }
  .status {
    margin: 0;
    color: var(--tile-muted, var(--muted));
    font-size: var(--fs-control);
  }
</style>
