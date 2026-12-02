<script lang="ts">
  import { onMount } from "svelte";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import { minutesOf, phaseLabel, stepsAround } from "./focus";
  import { focusTimer as t } from "./timer.svelte";
  import { studyTimer } from "../../../studyTimer.svelte";
  import type { WidgetLookProps } from "../types";

  /**
   * Study queue rows: the session's phases as stacked pill rows (a glyph, the phase, its
   * length), the running one first, filling with the widget's colour, with its own round
   * action at the end; before a session the first row starts it.
   */
  let { id, onview }: WidgetLookProps = $props();
  onMount(() => studyTimer.use());
  const steps = $derived(stepsAround(t.step, t.done, 3, 0, { focus: t.focusSeconds, rest: t.restSeconds }));
</script>

<section class="home-widget look" aria-labelledby={id}>
  <h3 class="sr" {id}>Focus</h3>
  <ol class="rows">
    {#each steps as step, at (step.step)}
      {@const live = at === 0 && !t.idle}
      <li class="row" class:live class:paused={live && t.paused} style:--done={live ? t.done : 0}>
        {#if live}<span class="fill" aria-hidden="true"></span>{/if}
        <span class="lead"><Glyph name={step.phase === "short_break" ? "cup" : "timer"} size={22} /></span>
        <span class="text">
          {#if live}<b role="timer" aria-label={t.spoken}>{studyTimer.clock}</b><small>{t.status}</small>
          {:else}<b>{phaseLabel(step.phase)}</b>{#if step.seconds}<small>{minutesOf(step.seconds)}</small>{/if}{/if}
        </span>
        {#if at === 0 && t.idle}
          <button type="button" class="act tone" aria-label="Start" disabled={t.blocked} onclick={() => t.act("start")}><Glyph name="play" size={18} /></button>
        {:else if live}
          {#if t.paused}
            <button type="button" class="act" aria-label="Stop" disabled={t.blocked} onclick={() => t.act("stop")}><Glyph name="stop" size={16} /></button>
            <button type="button" class="act tone" aria-label="Resume" disabled={t.blocked} onclick={() => t.act("resume")}><Glyph name="play" size={18} /></button>
          {:else}<button type="button" class="act tone" aria-label="Pause" disabled={t.blocked} onclick={() => t.act("pause")}><Glyph name="pause" size={18} /></button>{/if}
        {/if}
      </li>
    {/each}
  </ol>
  {#if onview}<button type="button" class="open" aria-label="Open study" onclick={() => onview("study")}></button>{/if}
  {#if t.error}<p class="quiet" role="status">{t.error}</p>{/if}
</section>

<style>
  .look {
    position: relative;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    color: var(--tile-ink);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  /* The whole tile opens Study; the rows' buttons sit above it. */
  .open {
    position: absolute;
    inset: calc(var(--tile-pad) * -1);
    z-index: 0;
    padding: 0;
    border-radius: var(--tile-radius);
    background: none;
  }
  .rows {
    flex: 1 1 auto;
    display: grid;
    grid-auto-rows: minmax(48px, 1fr);
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    position: relative;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    padding: 0 8px 0 16px;
    border-radius: 999px;
    background: var(--tile-well);
    pointer-events: none;
  }
  .fill {
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--tile-accent) 26%, var(--tile-well));
    transform-origin: left;
    transform: scaleX(var(--done));
  }
  .row > :not(.fill) {
    position: relative;
  }
  .lead {
    display: grid;
    color: var(--tile-accent-ink);
  }
  .text {
    flex: 1 1 auto;
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
  }
  .text b {
    overflow: hidden;
    font: 600 var(--fs-control) / 1.1 var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .text small {
    color: var(--tile-muted);
    font: 500 var(--fs-label) / 1.2 var(--font-ui);
    white-space: nowrap;
  }
  .live .text small {
    color: var(--tile-ink);
  }
  .live .text b {
    font: var(--tile-number-weight) clamp(22px, 9cqi, 44px) / 1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .paused .text b {
    color: var(--tile-muted);
  }
  .act {
    position: relative;
    z-index: 1;
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border-radius: 999px;
    background: var(--tile-well-hi);
    color: var(--tile-ink);
    pointer-events: auto;
  }
  .act:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tile-ink) 14%, var(--tile-well-hi));
  }
  .act.tone {
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .act.tone:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tile-accent) 86%, var(--tile-ink));
  }
  .quiet {
    margin: 0;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
</style>
