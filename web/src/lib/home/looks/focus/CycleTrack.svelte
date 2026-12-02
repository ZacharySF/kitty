<script lang="ts">
  import { onMount } from "svelte";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import { phaseLabel, stepsAround } from "./focus";
  import { focusTimer as t } from "./timer.svelte";
  import { studyTimer } from "../../../studyTimer.svelte";
  import type { WidgetLookProps } from "../types";

  /**
   * Cycle track: the session as one thick battery-style track (priming, then focus and
   * breaks in turn, each as long as its phase), the finished ones full and the running one
   * filling; the focus rounds done, large, in the corner.
   */
  let { id, onview }: WidgetLookProps = $props();
  onMount(() => studyTimer.use());
  const steps = $derived(stepsAround(t.step, t.done, 7, 3, { focus: t.focusSeconds || 1500, rest: t.restSeconds || 300 }));
</script>

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} {onview} glyph={t.phase === "short_break" ? "cup" : "timer"}>
    {#snippet meta()}{#if !t.idle}<b class="count">{t.rounds}</b> done{/if}{/snippet}
  </Head>

  <div class="now">
    {#if t.idle}<span class="time waiting">{t.length}</span>
    {:else}<span class="time" class:waiting={t.paused} role="timer" aria-label={t.spoken}>{studyTimer.clock}</span>{/if}
    {#if !t.idle && t.status !== "Focus"}<span class="of">{t.status}</span>{/if}
    <span class="controls">
      {#if t.idle}<button type="button" class="round tone" aria-label="Start" title={t.length ? `Start ${t.length}` : "Start"} disabled={t.blocked} onclick={() => t.act("start")}><Glyph name="play" size={18} /></button>
      {:else}
        <button type="button" class="round" aria-label="Stop" disabled={t.blocked} onclick={() => t.act("stop")}><Glyph name="stop" size={16} /></button>
        {#if t.paused}<button type="button" class="round tone" aria-label="Resume" disabled={t.blocked} onclick={() => t.act("resume")}><Glyph name="play" size={18} /></button>
        {:else}<button type="button" class="round tone" aria-label="Pause" disabled={t.blocked} onclick={() => t.act("pause")}><Glyph name="pause" size={18} /></button>{/if}
      {/if}
    </span>
  </div>

  <div class="track" aria-hidden="true">
    {#each steps as step (step.step)}
      <span class={`seg ${step.phase}`} title={phaseLabel(step.phase)} style:flex-grow={step.seconds}><span style:--fill={step.fill}></span></span>
    {/each}
  </div>
  {#if t.error}<p class="quiet" role="status">{t.error}</p>{/if}
</section>

<style>
  .look {
    position: relative;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 12px;
    min-height: 0;
    color: var(--tile-ink);
  }
  button {
    position: relative;
    z-index: 1;
    padding: 0;
    color: var(--tile-ink);
  }
  .count {
    color: var(--tile-accent-ink);
    font: var(--tile-number-weight) 17px / 1 var(--tile-number-font);
    font-variant-numeric: tabular-nums;
  }
  .now {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px 10px;
    min-width: 0;
  }
  .time {
    font: var(--tile-number-weight) clamp(32px, 14cqi, 84px) / 1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .waiting {
    color: var(--tile-muted);
  }
  .of {
    color: var(--tile-muted);
    font: 500 var(--fs-control) / 1.2 var(--font-ui);
  }
  .controls {
    display: flex;
    gap: 8px;
    align-self: center;
    margin-left: auto;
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
  /* The session: thick rounded cells, each as long as its phase; breaks in the break colour. */
  .track {
    display: flex;
    gap: 4px;
    height: 20px;
  }
  .seg {
    --seg: var(--tile-accent);
    position: relative;
    overflow: hidden;
    flex-basis: 0;
    min-width: 6px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--seg) 22%, var(--tile-well));
  }
  .seg.short_break {
    --seg: var(--success);
  }
  .seg.priming {
    --seg: var(--tile-muted);
  }
  .seg > span {
    position: absolute;
    inset: 0;
    background: var(--seg);
    transform-origin: left;
    transform: scaleX(var(--fill));
  }
  /* Narrow: the time on its own line, the controls under the status. */
  @container (max-width: 260px) {
    .of {
      flex-basis: 100%;
      order: 2;
    }
  }
  .quiet {
    margin: 0;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
</style>
