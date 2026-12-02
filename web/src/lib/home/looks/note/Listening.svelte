<script lang="ts">
  import { talkClock } from "../../../rika/rika";
  import type { Dictation } from "./dictation.svelte";

  /**
   * While a note is being dictated: how long it has listened, in large type, and the
   * microphone's real loudness as bars (`bars` of them, newest at the right). Until the
   * transcriber is ready (its model may still be loading) it says so instead of a time.
   */
  let { dictation, bars = 16 }: { dictation: Dictation; bars?: number } = $props();
  const shown = $derived([...Array(Math.max(0, bars - dictation.levels.length)).fill(0), ...dictation.levels.slice(-bars)]);
</script>

<div class="live">
  <span class="rec" aria-hidden="true"></span>
  {#if dictation.phase === "listening" || dictation.phase === "finishing"}
    <span class="clock" role="timer" aria-label="Dictating">{talkClock(dictation.seconds)}</span>
  {:else}
    <span class="wait" role="status">Getting ready…</span>
  {/if}
  {#if bars}
    <span class="levels" aria-hidden="true">{#each shown as value, index (index)}<i style:--lv={Math.max(0.08, value)}></i>{/each}</span>
  {/if}
</div>

<style>
  .live {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    color: var(--tile-ink, var(--ink));
  }
  .rec {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--error);
  }
  .clock {
    font-family: var(--tile-number-font, var(--font-code));
    font-weight: var(--tile-number-weight, 600);
    letter-spacing: var(--tile-number-tracking, -0.03em);
    font-size: var(--clock-size, 40px);
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .wait {
    color: var(--tile-muted, var(--muted));
    font: 500 var(--fs-control) / 1.2 var(--font-ui);
  }
  .levels {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 3px;
    height: var(--levels-h, 36px);
    overflow: hidden;
  }
  .levels i {
    flex: none;
    width: 4px;
    height: 100%;
    border-radius: 2px;
    background: var(--tile-accent, var(--accent));
    transform: scaleY(var(--lv));
  }
  /* The bars move with every frame of sound; under reduced motion the time alone shows it listens. */
  @media (prefers-reduced-motion: reduce) {
    .levels {
      visibility: hidden;
    }
  }
  :global(:root[data-motion="reduced"]) .levels {
    visibility: hidden;
  }
</style>
