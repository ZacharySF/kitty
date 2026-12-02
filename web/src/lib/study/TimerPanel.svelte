<script lang="ts">
  import { Button } from "@nunera/bracket";
  import Select from "../ui/Select.svelte";
  import TimerSettings from "./TimerSettings.svelte";
  import { minutesLabel, phaseLabel, type Settings, type Workspace } from "./types";

  /** The session's timer band, at the foot of the column: phase and clock with the controls on its line, the phase's bar under both. Shortcuts live in the buttons' titles. */
  let { data, targetId = $bindable(), remaining, clockLabel, phaseTotal, disabled, ontimer, onsettings }: {
    data: Workspace;
    targetId: string;
    remaining: number;
    clockLabel: string;
    phaseTotal: number;
    disabled: boolean;
    ontimer: (action: string) => void;
    onsettings: (next: Settings) => Promise<boolean>;
  } = $props();

  const timer = $derived(data.timer);
  const goal = $derived(data.targets.find((item) => String(item.id) === targetId));
  const rhythm = $derived(`5 min priming, ${minutesLabel(data.settings.focus_seconds)} focus, ${minutesLabel(data.settings.short_break_seconds)} break, repeat. Only completed focus counts.`);
  const goals = $derived([{ value: "", label: "No goal" }, ...data.targets.map((item) => ({ value: String(item.id), label: item.title ?? "" }))]);
  const status = $derived(timer.status === "paused" ? "Paused" : timer.status === "running" ? phaseLabel(timer.phase) : "Ready");
  const done = $derived(phaseTotal ? Math.min(1, Math.max(0, 1 - remaining / phaseTotal)) : 0);
  const total = $derived(`${Math.floor(phaseTotal / 60)}:${(phaseTotal % 60).toString().padStart(2, "0")}`);
</script>

<section class="band" class:break-phase={timer.phase === "short_break"} aria-label="Session timer">
  <hr class="rule" />
  <div class="line">
    <div class="time">
      <span class="state" title={rhythm}><span>{status}</span><span class="num">Session {timer.cycle + 1}</span>{#if timer.status !== "idle" && goal}<span class="goal-name">{goal.title}</span>{/if}</span>
      <span class="clock" role="timer">{clockLabel}</span>
    </div>
    <div class="actions">
      {#if timer.status === "idle" && data.targets.length}<span class="goal"><Select kind="list" label="Goal" options={goals} bind:value={targetId} {disabled} /></span>{/if}
      <TimerSettings settings={data.settings} {disabled} onsave={onsettings} />
      {#if timer.phase === "short_break" && timer.status !== "idle"}<Button variant="ghost" title="Skip break (B)" {disabled} onclick={() => ontimer("skip_break")}>Skip break</Button>{/if}
      {#if timer.status !== "idle"}<Button variant="ghost" title="Stop (S)" {disabled} onclick={() => ontimer("stop")}>Stop</Button>{/if}
      {#if timer.status === "running"}<Button size="lg" variant="solid" intent="primary" title="Pause (Space)" {disabled} onclick={() => ontimer("pause")}>Pause</Button>
      {:else if timer.status === "paused"}<Button size="lg" variant="solid" intent="primary" title="Resume (Space)" {disabled} onclick={() => ontimer("resume")}>Resume</Button>
      {:else}<Button variant="solid" intent="primary" size="lg" title="Start session (Space)" {disabled} onclick={() => ontimer("start")}>Start session</Button>{/if}
    </div>
  </div>
  <div class="bar" role="progressbar" aria-label={`${phaseLabel(timer.phase)}, ${clockLabel.replace(/^0/, "")} left of ${total}`}
    aria-valuemin={0} aria-valuemax={phaseTotal} aria-valuenow={Math.round(phaseTotal - remaining)}><i style:transform={`scaleX(${done})`}></i></div>
</section>

<style>
  .band {
    display: grid;
    gap: 16px;
    margin-top: auto;
  }
  .rule {
    width: 100%;
    height: 0;
    margin: 0;
    border: 0;
    border-top: 1px solid var(--hairline);
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: 16px 28px;
  }
  .time {
    display: grid;
    gap: 6px;
  }
  .clock {
    color: var(--ink);
    font: 500 60px/1 var(--font-code);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.04em;
  }
  .state {
    display: flex;
    align-items: baseline;
    gap: 10px;
    color: var(--muted);
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  .bar {
    height: 4px;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 10%, transparent);
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--accent);
    transform-origin: left;
    transition: transform 1s linear;
  }
  .break-phase .bar i {
    background: var(--success);
  }
  .num {
    color: var(--subtle);
    font: 500 var(--fs-chrome) / 1 var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  .goal-name {
    color: var(--ink);
    font-weight: 500;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  /* The session's one big control: hit it without looking. Outranks the shared control height. */
  :global(:root body) .actions :global(.br-btn[data-size="lg"]) {
    height: calc(var(--control-h-lg) + 12px);
    min-height: calc(var(--control-h-lg) + 12px);
    padding-inline: 26px;
    font-size: calc(var(--fs-control) + 2.5px);
  }
  @media (prefers-reduced-motion: reduce) {
    .bar i {
      transition: none;
    }
  }
  :global(:root[data-motion="reduced"]) .bar i {
    transition: none;
  }
</style>
