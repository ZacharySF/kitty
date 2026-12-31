<script lang="ts">
  import type { CalendarEvent } from "../calendar/types";
  import { correctionsOf } from "./corrections";
  import { anyFormula } from "./formulas";
  import { nightOf, scopeFor } from "./pages";
  import { openParts } from "./problem";
  import { WHAT, type NightView, type What } from "./view";

  /** What his pages can do for an exam, a word for each that has something behind it, under its time in the calendar. */
  let { event, onopen }: { event: CalendarEvent; onopen: (view: NightView) => void } = $props();
  let has = $state.raw<{ view: Omit<NightView, "what">; what: What[] } | null>(null);
  // Its name or its time may be changed while it stands open.
  const of = $derived(`${event.id} ${event.start} ${event.title} ${event.subject_id}`);
  $effect(() => {
    void of;
    let gone = false;
    void (async () => {
      const scope = await scopeFor(event), { hand, pages } = await nightOf(scope, true);
      if (gone) return;
      const there: Record<What, boolean> = { sheet: anyFormula(pages), replay: pages.length > 0, corrected: correctionsOf(pages).length > 0, numbers: hand && openParts(pages).length > 0 };
      has = { view: { scope }, what: (Object.keys(WHAT) as What[]).filter((one) => there[one]) };
    })().catch(() => { /* The event opens without them. */ });
    return () => { gone = true; has = null; };
  });
</script>

{#if has?.what.length}
  <div class="pages" role="group" aria-label="From your pages">
    {#each has.what as what (what)}<button type="button" onclick={() => onopen({ ...has!.view, what })}>{WHAT[what]}</button>{/each}
  </div>
{/if}

<style>
  .pages {
    display: flex;
    gap: 14px;
    height: 24px;
  }
  button {
    padding: 0;
    background: none;
    color: var(--on);
    font: 400 14px / 24px var(--font-ui);
    white-space: nowrap;
  }
  button:is(:hover, :focus-visible) {
    text-decoration: underline 1px;
    text-underline-offset: 4px;
  }
  button:focus-visible {
    outline: 1px solid var(--on);
    outline-offset: 2px;
  }
</style>
