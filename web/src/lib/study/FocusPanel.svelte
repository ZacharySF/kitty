<script lang="ts">
  import { studyTimer } from "../studyTimer.svelte";
  import { classWords, subjectOf } from "./planning";
  import type { Workspace } from "./types";

  /** The running timer, tall in its class's colour; a break is the same panel in neutral. */
  let { data, remaining, clock, total, disabled, onaction }: {
    data: Workspace;
    /** Seconds left of the phase, and as "18:42". */
    remaining: number;
    clock: string;
    total: number;
    disabled: boolean;
    onaction: (action: string) => void;
  } = $props();

  const timer = $derived(data.timer);
  const resting = $derived(timer.phase === "short_break");
  const subject = $derived(subjectOf(data, timer.subject_id));
  const phase = $derived(resting ? "Break" : `Focus ${timer.cycle + 1}`);
  const gone = $derived(total ? Math.min(1, Math.max(0, 1 - remaining / total)) : 0);
</script>

<section class="panel-run" class:resting aria-label="Session timer" style:--k={resting ? "var(--ink)" : (subject?.color ?? "var(--accent)")}>
  <h2 title={subject?.name}>{subject ? classWords(subject.name ?? "").code : "Study"}</h2>
  <p>{timer.status === "paused" ? `${phase}, paused` : phase}</p>
  <span class="clock" role="timer">{clock}</span>
  <div class="line" role="progressbar" aria-label={phase} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.round(total - remaining)}><i style:width={`${gone * 100}%`}></i></div>
  {#if studyTimer.error}<p class="failed" role="alert">{studyTimer.error}</p>{/if}
  <div class="go">
    {#if timer.status === "running"}
      <button type="button" class="main" title="Pause (Space)" {disabled} onclick={() => onaction("pause")}><svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.3" /><rect x="13.8" y="5" width="4.2" height="14" rx="1.3" /></svg>Pause</button>
    {:else}
      <button type="button" class="main" title="Resume (Space)" {disabled} onclick={() => onaction("resume")}><svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M8 5.6v12.8a.8.8 0 0 0 1.2.7l10.2-6.4a.8.8 0 0 0 0-1.4L9.2 4.9A.8.8 0 0 0 8 5.6Z" /></svg>Resume</button>
    {/if}
    <button type="button" title="Stop (S)" {disabled} onclick={() => onaction("stop")}>Stop</button>
    {#if resting}<button type="button" class="skip" title="Skip break (B)" {disabled} onclick={() => onaction("skip_break")}>Skip break</button>{/if}
  </div>
</section>

<style>
  .panel-run {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 420px;
    padding: 26px 28px;
    border-radius: var(--r-card);
    background: linear-gradient(170deg, color-mix(in srgb, var(--k) 34%, var(--solid-panel)), color-mix(in srgb, var(--k) 12%, var(--solid-panel)));
  }
  .resting {
    background: color-mix(in srgb, var(--ink) 7%, var(--solid-panel));
  }
  h2 {
    margin: 0;
    font: 650 24px / 1.2 var(--font-ui);
    letter-spacing: -0.015em;
    overflow-wrap: anywhere;
  }
  p {
    margin: 4px 0 0;
    color: color-mix(in srgb, var(--ink) 72%, transparent);
    font-size: 15px;
  }
  .failed {
    margin-top: 16px;
    color: var(--warning);
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .clock {
    margin-top: auto;
    padding-top: 24px;
    font: 600 clamp(76px, 25cqw, 128px) / 1 var(--font-ui);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.055em;
    white-space: nowrap;
  }
  .line {
    height: 6px;
    margin-top: 26px;
    overflow: hidden;
    border-radius: var(--r-panel);
    background: color-mix(in srgb, var(--ink) 14%, transparent);
  }
  .line i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--ink);
    transition: width 1s linear;
  }
  .go {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 22px;
  }
  .go button {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 46px;
    padding: 0 18px;
    border-radius: min(23px, calc(var(--r-panel) * 4));
    background: color-mix(in srgb, var(--ink) 12%, transparent);
    font: 500 15px / 1 var(--font-ui);
  }
  .go button:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 18%, transparent);
  }
  .go .main {
    padding: 0 24px;
    background: var(--ink);
    color: var(--solid-panel);
    font-size: 16px;
    font-weight: 600;
  }
  .go .main:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 88%, transparent);
  }
  .skip {
    margin-left: auto;
  }
  @media (prefers-reduced-motion: reduce) {
    .line i {
      transition: none;
    }
  }
</style>
