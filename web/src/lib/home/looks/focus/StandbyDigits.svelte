<script lang="ts">
  import { onMount } from "svelte";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import { focusTimer as t } from "./timer.svelte";
  import { studyTimer } from "../../../studyTimer.svelte";
  import type { WidgetLookProps } from "../types";

  /**
   * StandBy digits: the time left (the focus length before a session) in mono digits that
   * fill the tile, its colon in the widget's colour, and one slim bar of the phase run so far.
   */
  let { id, onview }: WidgetLookProps = $props();
  onMount(() => studyTimer.use());
  /** Minutes and seconds apart, so the colon between them can take the widget's colour. */
  const [minutes, seconds] = $derived(t.clock.split(":"));
</script>

<section class="home-widget look" class:running={!t.idle && !t.paused} aria-labelledby={id}>
  <Head {id} {onview} glyph={t.phase === "short_break" ? "cup" : "timer"}>
    {#snippet meta()}{#if !t.idle && t.status !== "Focus"}{t.status}{/if}{/snippet}
    {#snippet tail()}
      {#if t.idle}<button type="button" class="act tone" aria-label="Start" title={t.length ? `Start ${t.length}` : "Start"} disabled={t.blocked} onclick={() => t.act("start")}><Glyph name="play" size={15} /></button>
      {:else if t.paused}
        <button type="button" class="act" aria-label="Stop" disabled={t.blocked} onclick={() => t.act("stop")}><Glyph name="stop" size={14} /></button>
        <button type="button" class="act tone" aria-label="Resume" disabled={t.blocked} onclick={() => t.act("resume")}><Glyph name="play" size={15} /></button>
      {:else}<button type="button" class="act" aria-label="Pause" disabled={t.blocked} onclick={() => t.act("pause")}><Glyph name="pause" size={15} /></button>{/if}
    {/snippet}
  </Head>
  {#if t.idle}<span class="digits waiting">{#if t.clock}{minutes}<span class="colon">:</span>{seconds}{/if}</span>
  {:else}<span class="digits" class:waiting={t.paused} role="timer" aria-label={t.spoken}>{minutes}<span class="colon">:</span>{seconds}</span>{/if}
  <div class="bar" aria-hidden="true"><span style:--done={t.done}></span></div>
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
  button {
    position: relative;
    z-index: 1;
    padding: 0;
    color: var(--tile-ink);
  }
  .act {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .act:hover:not(:disabled) {
    background: var(--tile-well-hi);
  }
  .act.tone {
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .act.tone:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tile-accent) 86%, var(--tile-ink));
  }
  .digits {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    color: var(--tile-ink);
    /* Five mono characters fill the width: each is about 0.6em wide. */
    font: 600 clamp(48px, 30cqi, 220px) / 1 var(--font-code);
    letter-spacing: -0.05em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .digits.waiting {
    color: var(--tile-muted);
  }
  .colon {
    color: var(--tile-accent-ink);
  }
  .running .colon {
    animation: tick 2s steps(1, end) infinite;
  }
  .bar {
    flex: none;
    height: 6px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .bar span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--tile-accent);
    transform-origin: left;
    transform: scaleX(var(--done));
  }
  @keyframes tick {
    50% {
      opacity: 0.25;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .running .colon {
      animation: none;
    }
  }
  :global(:root[data-motion="reduced"]) .running .colon {
    animation: none;
  }
  .quiet {
    margin: 0;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
</style>
