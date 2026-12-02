<script lang="ts">
  import { onMount } from "svelte";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import { focusTimer as t } from "./timer.svelte";
  import { studyTimer } from "../../../studyTimer.svelte";
  import type { WidgetLookProps } from "../types";

  /**
   * Tonal dial with FAB: the classic widget's tick bezel (sixty ticks, every fifth longer,
   * all lit before a session and going out clockwise from the top as the phase runs) on a
   * round tonal dial, with Start, Pause or Resume as a round button at its heart.
   */
  let { id, onview }: WidgetLookProps = $props();
  onMount(() => studyTimer.use());
  const TICKS = 60;
  const lit = $derived(Math.ceil((1 - t.done) * TICKS));
</script>

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} {onview} glyph={t.phase === "short_break" ? "cup" : "timer"}>
    {#snippet meta()}{#if !t.idle && t.status !== "Focus"}{t.status}{/if}{/snippet}
  </Head>
  <div class="body">
    <div class="dial" class:paused={t.paused}>
      <svg class="bezel" viewBox="0 0 120 120" aria-hidden="true">
        {#each { length: TICKS } as _, at (at)}
          <line x1="60" y1="5" x2="60" y2={at % 5 === 0 ? 20 : 14} class:on={at >= TICKS - lit} transform={`rotate(${at * 6} 60 60)`} />
        {/each}
      </svg>
      {#if t.idle}
        <button type="button" class="fab start" aria-label="Start" title={t.length ? `Start ${t.length}` : "Start"} disabled={t.blocked} onclick={() => t.act("start")}><Glyph name="play" size={26} /></button>
      {:else if t.paused}
        <button type="button" class="fab start" aria-label="Resume" disabled={t.blocked} onclick={() => t.act("resume")}><Glyph name="play" size={26} /></button>
      {:else}
        <button type="button" class="fab" aria-label="Pause" disabled={t.blocked} onclick={() => t.act("pause")}><Glyph name="pause" size={26} /></button>
      {/if}
    </div>
    <div class="side">
      {#if t.idle}<span class="time waiting">{t.length}</span>
      {:else}<span class="time" class:waiting={t.paused} role="timer" aria-label={t.spoken}>{studyTimer.clock}</span>{/if}
      {#if !t.idle}<button type="button" class="chip" disabled={t.blocked} onclick={() => t.act("stop")}><Glyph name="stop" size={14} />Stop</button>{/if}
    </div>
  </div>
  {#if t.error}<p class="quiet" role="status">{t.error}</p>{/if}
</section>

<style>
  .look {
    position: relative;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
    color: var(--tile-ink);
  }
  button {
    position: relative;
    z-index: 1;
    padding: 0;
    color: var(--tile-ink);
  }
  .body {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .dial {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    width: clamp(112px, 50cqi, 240px);
    aspect-ratio: 1;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .bezel {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    stroke: color-mix(in srgb, var(--tile-accent) 22%, var(--tile-well-hi));
    stroke-width: 2.6;
    stroke-linecap: round;
  }
  .bezel line.on {
    stroke: var(--tile-accent);
  }
  .paused .bezel {
    opacity: 0.55;
  }
  .fab {
    display: grid;
    place-items: center;
    width: 40%;
    aspect-ratio: 1;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .fab:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tile-accent) 86%, var(--tile-ink));
  }
  .start > :global(svg) {
    transform: translateX(2px);
  }
  .side {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .time {
    font: var(--tile-number-weight) clamp(22px, 9cqi, 72px) / 1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .waiting {
    color: var(--tile-muted);
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 14px;
    border-radius: 999px;
    background: var(--tile-well);
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  .chip:hover:not(:disabled) {
    background: var(--tile-well-hi);
  }
  /* Wide enough: the dial at the left, the time and Stop beside it. */
  @container (min-width: 340px) {
    .body {
      flex-direction: row;
      justify-content: flex-start;
      gap: clamp(18px, 5cqi, 40px);
    }
    .dial {
      width: clamp(120px, 36cqi, 240px);
    }
    .side {
      flex-direction: column;
      align-items: flex-start;
      gap: 12px;
    }
    .time {
      font-size: clamp(36px, 11cqi, 88px);
    }
  }
  .quiet {
    margin: 0;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
</style>
