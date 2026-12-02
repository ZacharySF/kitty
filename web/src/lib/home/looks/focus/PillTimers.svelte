<script lang="ts">
  import { onMount } from "svelte";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import { presets } from "./focus";
  import { focusTimer as t } from "./timer.svelte";
  import { studyTimer } from "../../../studyTimer.svelte";
  import type { WidgetLookProps } from "../types";

  /**
   * Material timer pills (the default Focus look): before a session, tall tonal pills for
   * the focus length (pressing one sets it, as Study's timer settings do) and a round Start.
   * Running, one wide pill shows the time left and fills with the widget's colour as the
   * phase runs, beside Stop and a round Pause or Resume.
   */
  let { id, onview }: WidgetLookProps = $props();
  onMount(() => studyTimer.use());
  const pills = $derived(t.settings.revision === undefined ? [] : presets(t.focusSeconds));
</script>

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} {onview} glyph={t.phase === "short_break" ? "cup" : "timer"}>
    {#snippet meta()}{#if !t.idle}{t.status === "Focus" ? `Round ${t.rounds + 1}` : t.status}{/if}{/snippet}
  </Head>

  {#if t.idle}
    <div class="presets" class:bare={!pills.length}>
      {#if pills.length}
        <div class="lengths" role="group" aria-label="Focus length">
          {#each pills as pill, at (pill.minutes)}
            <button type="button" class="tp" class:tall={at < 2} aria-pressed={pill.on} aria-label={`${pill.minutes} minutes`} disabled={t.blocked}
              onclick={() => t.setLength(pill.minutes)}>{pill.minutes}m</button>
          {/each}
        </div>
      {/if}
      <button type="button" class="fab" aria-label="Start" title={t.length ? `Start ${t.length}` : "Start"} disabled={t.blocked} onclick={() => t.act("start")}>
        <Glyph name="play" size={26} />
      </button>
    </div>
  {:else}
    <div class="live">
      <div class="hero" class:paused={t.paused} style:--done={t.done}>
        <span class="fill" aria-hidden="true"></span>
        <span class="time" role="timer" aria-label={t.spoken}>{studyTimer.clock}</span>
      </div>
      <button type="button" class="tp stop" disabled={t.blocked} onclick={() => t.act("stop")}><Glyph name="stop" size={18} /><span>Stop</span></button>
      {#if t.paused}
        <button type="button" class="fab" aria-label="Resume" disabled={t.blocked} onclick={() => t.act("resume")}><Glyph name="play" size={24} /></button>
      {:else}
        <button type="button" class="fab" aria-label="Pause" disabled={t.blocked} onclick={() => t.act("pause")}><Glyph name="pause" size={24} /></button>
      {/if}
    </div>
  {/if}
  {#if t.error}<p class="quiet" role="status">{t.error}</p>{/if}
</section>

<style>
  .look {
    position: relative;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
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
  .tp {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
    min-height: 44px;
    border-radius: 999px;
    background: var(--tile-well);
    font: var(--tile-number-weight) clamp(18px, 7cqi, 30px) / 1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .tp[aria-pressed="true"] {
    background: color-mix(in srgb, var(--tile-accent) 34%, var(--tile-well-hi));
  }
  .tp:hover:not(:disabled) {
    background: var(--tile-well-hi);
  }
  .tp[aria-pressed="true"]:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tile-accent) 44%, var(--tile-well-hi));
  }
  .fab {
    display: grid;
    place-items: center;
    min-height: 44px;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .fab:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tile-accent) 86%, var(--tile-ink));
  }

  /* Before a session: two tall pills, the third over the round Start. */
  .presets {
    flex: 1 1 auto;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-template-rows: 1fr 1fr;
    grid-auto-flow: column;
    gap: 8px;
    min-height: 104px;
  }
  .presets.bare {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr;
  }
  .lengths {
    display: contents;
  }
  .tall {
    grid-row: span 2;
  }
  .bare .fab {
    justify-self: start;
    width: 64px;
    height: 64px;
    align-self: end;
  }

  /* Running: one wide pill that fills as the phase runs, Stop and Pause beside or under it. */
  .live {
    flex: 1 1 auto;
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: minmax(72px, 1fr) 48px;
    gap: 8px;
  }
  .hero {
    position: relative;
    overflow: hidden;
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 0;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .fill {
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--tile-accent) 26%, var(--tile-well));
    transform-origin: left;
    transform: scaleX(var(--done));
  }
  .hero > :not(.fill) {
    position: relative;
  }
  .time {
    font: var(--tile-number-weight) clamp(30px, 13cqi, 64px) / 1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .paused .time {
    color: var(--tile-muted);
  }
  .stop {
    font: 600 var(--fs-control) / 1 var(--font-ui);
    letter-spacing: 0;
  }
  @container (min-width: 420px) {
    .live {
      grid-template-columns: 2.4fr 1fr;
      grid-template-rows: 1fr 1fr;
      grid-auto-flow: column;
    }
    .hero {
      grid-column: 1;
      grid-row: span 2;
    }
    .time {
      font-size: clamp(44px, 12cqi, 104px);
    }
  }
  .quiet {
    margin: 0;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
</style>
