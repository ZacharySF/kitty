<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { api } from "../api";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import type { Id, SprintDeal, SprintHistory, SprintRecord } from "./api";
  import type { MathSettings } from "./settings";
  import Spark from "./Spark.svelte";
  import { choose, clock, current, finish, perMinute, remainingSeconds, score, startSprint, trend, typed, type Sprint, type SprintResult } from "./sprint";

  /**
   * The mental-math sprint: one big prompt over a meter that drains. Typed, an answer is taken the instant it is right;
   * with four choices, keys 1–4 answer, +1 right and −1 wrong. Time up records the run and shows the trend.
   */
  let {
    settings,
    history,
    onrecorded,
    onstart,
  }: {
    settings: MathSettings;
    history: SprintHistory | null;
    onrecorded: () => Promise<void> | void;
    onstart?: () => void;
  } = $props();
  const pane = useWorkspaceContext();

  let status = $state<"idle" | "dealing" | "running" | "done">("idle");
  let run = $state<Sprint | null>(null);
  let sprintId: Id | null = null;
  let now = $state(performance.now());
  let answer = $state("");
  let flash = $state<"" | "right" | "wrong">("");
  let result = $state<SprintResult | null>(null);
  let recorded = $state(false);
  let error = $state("");
  let input = $state<HTMLInputElement>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;

  const duration = $derived(run?.duration_s ?? settings.duration_s);
  const mode = $derived(run?.mode ?? settings.mode);
  const remaining = $derived(run && status === "running" ? remainingSeconds(run, now) : status === "done" ? 0 : settings.duration_s);
  const past = $derived(
    (history?.sprints ?? [])
      .filter((item: SprintRecord) => item.mode === mode && item.duration_s === duration)
      .sort((a, b) => a.finished_at.localeCompare(b.finished_at))
      .map((item) => item.score),
  );
  const shape = $derived(trend(past));

  async function start() {
    if (status === "dealing" || status === "running") return;
    error = "";
    status = "dealing";
    try {
      const deal = await api<SprintDeal>("/math/sprints", { mode: settings.mode, duration_s: settings.duration_s, ops: settings.ops });
      sprintId = deal.sprint_id;
      run = startSprint(settings.mode, settings.duration_s, deal.problems, performance.now());
    } catch (cause) {
      error = (cause as Error).message;
      status = "idle";
      return;
    }
    answer = "";
    result = null;
    recorded = false;
    status = "running";
    now = performance.now();
    clearInterval(timer);
    timer = setInterval(() => {
      now = performance.now();
      if (run && remainingSeconds(run, now) <= 0) void end();
    }, 100);
    onstart?.();
    await tick();
    input?.focus({ preventScroll: true });
  }

  async function end() {
    if (!run || status !== "running") return;
    clearInterval(timer);
    result = finish(run, performance.now());
    status = "done";
    try {
      await api(`/math/sprints/${encodeURIComponent(String(sprintId))}/result`, result);
      await onrecorded();
      recorded = true;
    } catch (cause) {
      error = `The run was not saved: ${(cause as Error).message}`;
    }
  }

  /** Stop abandons the run: nothing is recorded. */
  function stop() {
    clearInterval(timer);
    run = null;
    status = "idle";
  }

  function pulse(kind: "right" | "wrong") {
    flash = kind;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => (flash = ""), 260);
  }

  function onType() {
    if (run && status === "running" && typed(run, answer, performance.now())) {
      answer = "";
      pulse("right");
    }
  }

  function pick(value: number) {
    if (!run || status !== "running") return;
    const verdict = choose(run, value, performance.now());
    if (verdict) pulse(verdict);
  }

  function onkey(event: KeyboardEvent) {
    if (!pane.active || event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.target as HTMLElement | null)?.closest("input,textarea,select,[contenteditable=true],[role=dialog]")) return;
    if (status === "running" && run?.mode === "mc") {
      const choices = current(run).choices ?? [];
      const index = Number(event.key) - 1;
      if (index >= 0 && index < choices.length) {
        event.preventDefault();
        pick(choices[index]);
      }
    } else if (status === "done" && event.key.toLowerCase() === "r" && !event.repeat) {
      event.preventDefault();
      void start();
    }
  }

  onDestroy(() => {
    clearInterval(timer);
    clearTimeout(flashTimer);
  });
</script>

<svelte:window onkeydown={onkey} />

<div class="sprint" class:right={flash === "right"} class:wrong={flash === "wrong"} role="group" aria-label="Mental math sprint">
  {#if status === "done" && run && result}
    <span class="figure final" data-score={result.score}>{result.score}</span>
    <p>{#if recorded && shape.newBest}<b>New best</b>{:else if recorded && past.length > 1}Best {shape.best}{:else if mode === "mc"}{run.right} right, {run.wrong} wrong{:else}{perMinute(run.right, duration).toFixed(1)} a minute{/if}</p>
    {#if recorded && past.length > 1}<Spark values={past} w={480} h={90} label="Sprint score trend" />{/if}
    <button type="button" class="button primary page-action" title="Again · R" onclick={start}>Again</button>
  {:else if status === "running" && run}
    <div class="run">
      <span class="meter" role="timer" aria-label={`${clock(remaining)} left`} style:--share={remaining / duration} style:--tone={remaining <= 5 ? "var(--warning)" : undefined}><i></i></span>
      <div><span>{clock(remaining)}</span>{#if run.mode === "mc" && run.wrong}<span>{run.wrong} wrong</span>{/if}<b data-live-score>{score(run)}</b></div>
    </div>
    <span class="prompt" data-prompt>{current(run).q} =</span>
    {#if run.mode === "zetamac"}
      <input bind:this={input} class="typed" inputmode="numeric" autocomplete="off" aria-label="Answer" bind:value={answer} oninput={onType} />
    {:else}
      <div class="choices" role="group" aria-label="Choices">
        {#each current(run).choices ?? [] as value, index (`${run.index}:${value}`)}
          <button type="button" class="choice" onclick={() => pick(value)}><kbd>{index + 1}</kbd>{value}</button>
        {/each}
      </div>
    {/if}
    <button type="button" class="text-button" onclick={stop}>Stop</button>
  {:else}
    <span class="figure clock">{clock(settings.duration_s)}</span>
    {#if mode === "mc"}<p>+1 right, −1 wrong</p>{/if}
    <button type="button" class="button primary page-action" disabled={status === "dealing"} onclick={start}>Start sprint</button>
  {/if}
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
</div>

<style>
  .sprint {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    gap: 24px;
    width: min(100%, 560px);
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  p b {
    color: var(--success);
    font-weight: 600;
  }
  .clock,
  .final {
    font-size: 88px;
  }
  .run {
    display: grid;
    gap: 8px;
    width: 100%;
    margin-bottom: 40px;
    color: var(--muted);
    font-size: var(--fs-heading);
    font-variant-numeric: tabular-nums;
  }
  /* It follows the clock ten times a second, so it needs no easing of its own. */
  .run i {
    transition: none;
  }
  .run div {
    display: flex;
    justify-content: space-between;
  }
  .run b {
    color: var(--ink);
    font-weight: 600;
  }
  .prompt {
    font: 600 56px / 1.1 var(--font-ui);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
    white-space: nowrap;
    transition: color var(--motion-ms, 140ms) ease;
  }
  .right .prompt {
    color: var(--success);
  }
  .wrong .prompt {
    color: var(--error);
  }
  :global(:root body) .sprint .typed {
    width: 200px;
    height: 60px;
    padding: 0;
    font-size: 34px;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  .choices {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    width: 100%;
  }
  .choices button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    height: 60px;
    overflow: hidden;
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
    background: none;
    font: 600 22px / 1 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 480px) {
    .prompt {
      font-size: 44px;
    }
    .choices {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
