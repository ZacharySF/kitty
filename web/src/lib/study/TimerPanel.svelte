<script lang="ts">
  import { Button } from "@nunera/bracket";
  import Select from "../ui/Select.svelte";
  import TimerSettings from "./TimerSettings.svelte";
  import { minutesLabel, phaseLabel, type Settings, type Workspace } from "./types";

  /** The session's timer band, under the current task: clock and state, the phase's bar, the controls and ⚙ settings. */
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
      <span class="clock" role="timer">{clockLabel}</span>
      <span class="state" title={rhythm}>{status}</span>
    </div>
    <div class="track">
      <div class="bar" role="progressbar" aria-label={`${phaseLabel(timer.phase)}, ${clockLabel.replace(/^0/, "")} left of ${total}`}
        aria-valuemin={0} aria-valuemax={phaseTotal} aria-valuenow={Math.round(phaseTotal - remaining)}><i style:transform={`scaleX(${done})`}></i></div>
      <span class="meta">
        <span class="num">Session {timer.cycle + 1}</span>
        {#if timer.status !== "idle" && goal}<span class="goal-name">{goal.title}</span>{/if}
        {#if timer.status === "idle" && data.targets.length}<span class="goal"><Select kind="list" label="Goal" options={goals} bind:value={targetId} {disabled} /></span>{/if}
      </span>
    </div>
    <div class="actions">
      {#if timer.status === "running"}<Button size="lg" variant="solid" intent="primary" {disabled} onclick={() => ontimer("pause")}>Pause <kbd>Space</kbd></Button>
      {:else if timer.status === "paused"}<Button size="lg" variant="solid" intent="primary" {disabled} onclick={() => ontimer("resume")}>Resume <kbd>Space</kbd></Button>
      {:else}<Button variant="solid" intent="primary" size="lg" {disabled} onclick={() => ontimer("start")}>Start session <kbd>Space</kbd></Button>{/if}
      {#if timer.phase === "short_break" && timer.status !== "idle"}<Button variant="ghost" {disabled} onclick={() => ontimer("skip_break")}>Skip break <kbd>B</kbd></Button>{/if}
      {#if timer.status !== "idle"}<Button variant="ghost" {disabled} onclick={() => ontimer("stop")}>Stop <kbd>S</kbd></Button>{/if}
      <TimerSettings settings={data.settings} {disabled} onsave={onsettings} />
    </div>
  </div>
</section>

<style>
  .band {
    display: grid;
    gap: 20px;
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
    align-items: center;
    gap: 16px 28px;
  }
  .time {
    display: grid;
    gap: 4px;
  }
  .clock {
    color: var(--ink);
    font: 500 60px/1 var(--font-code);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.04em;
  }
  .state {
    color: var(--muted);
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  .track {
    flex: 1;
    display: grid;
    gap: 8px;
    min-width: 120px;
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
  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    min-height: var(--control-h);
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .num {
    font: 500 var(--fs-chrome) / 1 var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  .goal-name {
    color: var(--ink);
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
    padding-inline: 22px;
    font-size: calc(var(--fs-control) + 2.5px);
  }
  kbd {
    font-size: 0.75em;
    opacity: 0.78;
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
