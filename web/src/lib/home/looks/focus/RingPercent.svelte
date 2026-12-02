<script lang="ts">
  import { onMount } from "svelte";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import { focusTimer as t } from "./timer.svelte";
  import { studyTimer } from "../../../studyTimer.svelte";
  import type { WidgetLookProps } from "../types";

  /**
   * Ring with percent: a thick ring of the phase run so far with its percent in the middle,
   * the time left beside it. Before a session the ring is the Start button.
   */
  let { id, onview }: WidgetLookProps = $props();
  onMount(() => studyTimer.use());
  const R = 42;
  const C = 2 * Math.PI * R;
  const percent = $derived(Math.round(t.done * 100));
</script>

{#snippet ring()}
  <svg class="ring" viewBox="0 0 100 100" aria-hidden="true">
    <circle class="track" cx="50" cy="50" r={R} />
    {#if t.done > 0}<circle class="arc" cx="50" cy="50" r={R} stroke-dasharray={`${C * t.done} ${C}`} transform="rotate(-90 50 50)" />{/if}
  </svg>
{/snippet}

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} {onview} glyph={t.phase === "short_break" ? "cup" : "timer"}>
    {#snippet meta()}{#if !t.idle && t.status !== "Focus"}{t.status}{:else if t.rounds}{`Round ${t.rounds + 1}`}{/if}{/snippet}
  </Head>

  <div class="body">
    {#if t.idle}
      <button type="button" class="dial start" aria-label="Start" title={t.length ? `Start ${t.length}` : "Start"} disabled={t.blocked} onclick={() => t.act("start")}>
        {@render ring()}<span class="centre"><Glyph name="play" size={40} /></span>
      </button>
    {:else}
      <div class="dial" class:paused={t.paused}>
        {@render ring()}<b class="centre pct">{percent}<small>%</small></b>
      </div>
    {/if}
    <div class="facts">
      {#if t.idle}<b class="big waiting">{t.length}</b>
      {:else}<b class="big" class:waiting={t.paused} role="timer" aria-label={t.spoken}>{studyTimer.clock}</b>{/if}
      {#if !t.idle}
        <span class="controls">
          {#if t.paused}
            <button type="button" class="round tone" aria-label="Resume" disabled={t.blocked} onclick={() => t.act("resume")}><Glyph name="play" size={18} /></button>
          {:else}
            <button type="button" class="round tone" aria-label="Pause" disabled={t.blocked} onclick={() => t.act("pause")}><Glyph name="pause" size={18} /></button>
          {/if}
          <button type="button" class="round" aria-label="Stop" disabled={t.blocked} onclick={() => t.act("stop")}><Glyph name="stop" size={18} /></button>
        </span>
      {/if}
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
    gap: 10px;
  }
  .dial {
    position: relative;
    display: grid;
    place-items: center;
    width: clamp(96px, 46cqi, 220px);
    aspect-ratio: 1;
    border-radius: 999px;
    background: none;
  }
  .ring {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  circle {
    fill: none;
    stroke-width: 10;
  }
  .track {
    stroke: var(--tile-well);
  }
  .arc {
    stroke: var(--tile-accent);
    stroke-linecap: round;
  }
  .paused .arc {
    opacity: 0.55;
  }
  .centre {
    position: relative;
  }
  .start {
    color: var(--tile-accent-ink);
  }
  .start:hover:not(:disabled) .track {
    stroke: var(--tile-well-hi);
  }
  .start .centre {
    transform: translateX(3%);
  }
  .pct {
    font: var(--tile-number-weight) clamp(22px, 13cqi, 60px) / 1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .pct small {
    margin-left: 1px;
    font-size: 0.55em;
  }
  .facts {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .big {
    font: var(--tile-number-weight) clamp(22px, 9cqi, 64px) / 1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .waiting {
    color: var(--tile-muted);
  }
  .controls {
    display: flex;
    gap: 8px;
  }
  .round {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .round:hover:not(:disabled) {
    background: var(--tile-well-hi);
  }
  .round.tone {
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .round.tone:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tile-accent) 86%, var(--tile-ink));
  }
  /* Wide enough: the ring at the left, the time and controls beside it. */
  @container (min-width: 340px) {
    .body {
      flex-direction: row;
      justify-content: flex-start;
      gap: clamp(18px, 5cqi, 40px);
    }
    .dial {
      width: clamp(120px, 34cqi, 220px);
    }
    .pct {
      font-size: clamp(28px, 8cqi, 60px);
    }
    .facts {
      flex-direction: column;
      align-items: flex-start;
    }
    .big {
      font-size: clamp(36px, 10cqi, 80px);
    }
  }
  .quiet {
    margin: 0;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
</style>
