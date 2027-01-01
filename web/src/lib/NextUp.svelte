<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import Icon from "./Icon.svelte";
  import { studyTimer } from "./studyTimer.svelte";
  import TimerSettings from "./TimerSettings.svelte";
  import Popover from "./ui/Popover.svelte";
  import { upNext } from "./upNext.svelte";
  import { whenLabel, type Row } from "./upNext";
  import type { View } from "./workspace";

  /**
   * The next thing to do (upNext.ts) in one line. Its round button does it. Its words, or a right click anywhere on the line,
   * list what comes after, start a focus and hold the timer's settings. While a focus runs the line is that timer, and the
   * button pauses it and goes on.
   */
  let { open = $bindable(false), study, revision, onview }: { open?: boolean; study: boolean; revision: number; onview: (view: View) => void } = $props();
  const SHOWN = 6;
  let settings = $state(false);
  let list = $state<HTMLElement>();
  $effect(() => { if (!open) settings = false; });
  const rows = $derived(upNext.rows.slice(0, SHOWN));
  const first = $derived<Row | undefined>(rows[0]);
  const timer = $derived(study ? studyTimer.result?.timer : undefined);
  const running = $derived(timer !== undefined && timer.status !== "idle");
  const stuck = $derived(studyTimer.busy || studyTimer.offline);
  /** What the button does while there is a timer. */
  const turn = $derived(timer?.status === "running" ? "Pause" : "Resume");
  const words = $derived(running ? `${studyTimer.phase} ${studyTimer.clock}` : first?.title ?? "Start focus");
  const does = $derived(running ? turn : first ? `Next: ${first.title}` : "Start focus");

  onMount(() => {
    const release = [upNext.use(), ...(study ? [studyTimer.use()] : [])];
    return () => { for (const stop of release) stop(); };
  });
  // What a page saved may change what is next.
  let seen = untrack(() => revision);
  $effect(() => {
    if (revision === seen) return;
    seen = revision;
    untrack(() => void upNext.load());
  });
  function go(row: Row) {
    open = false;
    upNext.open(row, onview);
  }
  /** Ticks it off. The box that was pressed goes with it, so the keyboard goes on to the next one. */
  async function finish(row: Row) {
    await upNext.finish(row);
    await tick();
    if (document.activeElement === document.body) list?.querySelector<HTMLElement>("input, button")?.focus();
  }
  function stop() {
    if (confirm("Discard unfinished focus time? Completed sessions remain saved.")) void studyTimer.act("stop");
  }
  function press() {
    if (running) void studyTimer.act(turn.toLowerCase());
    else if (first) go(first);
    else void studyTimer.act("start");
  }
</script>

{#snippet more()}
  <button type="button" class="icon-button" aria-label="Timer settings" title="Timer settings" aria-expanded={settings} onclick={() => (settings = !settings)}><Icon name="settings" size={16} /></button>
{/snippet}
{#if study || first}
  <div class="next" role="group" aria-label="Next step" oncontextmenu={(event) => { if (!(event.target as Element).closest("[popover]")) { event.preventDefault(); open = true; } }}>
    <button type="button" class="go" title={does} aria-label={does} disabled={stuck && (running || !first)} onclick={press}>
      <span><Icon name={running && turn === "Pause" ? "pause" : "play"} size={10} /></span>
    </button>
    <Popover label="What's next" bind:open class="next-list">
      {#snippet trigger(props)}<button type="button" class="words" aria-label={`${words}, what's next`} title={words} {...props}>
          {#if running}{studyTimer.phase}<span class="clock">{studyTimer.clock}</span>{:else}{words}{/if}
        </button>{/snippet}
      {#if running}
        <div class="controls">
          {#if timer?.phase === "short_break"}<button class="button" disabled={stuck} onclick={() => studyTimer.act("skip_break")}>Skip break</button>{/if}
          <button class="button" disabled={stuck} onclick={stop}>Stop</button>
          {@render more()}
        </div>
        {#if settings && studyTimer.result?.settings}<TimerSettings settings={studyTimer.result.settings} />{/if}
      {/if}
      <ul bind:this={list}>
        {#each rows as row (row.key)}
          <li>
            {#if row.task || row.reminder}<input type="checkbox" aria-label={`Done: ${row.title}`} disabled={upNext.busy.has(row.key)} checked={upNext.busy.has(row.key)} onchange={() => void finish(row)} />
            {:else}<span class="kind"><Icon name={row.icon} size={16} /></span>{/if}
            <button type="button" onclick={() => go(row)}><span>{row.title}</span><small class:late={row.overdue}>{whenLabel(row, upNext.now)}</small></button>
          </li>
        {:else}<li class="muted">Nothing is waiting.</li>{/each}
      </ul>
      {#if upNext.error}<p class="wrong" role="alert">{upNext.error}</p>{/if}
      {#if study && !running}
        <div class="controls"><button class="button" disabled={stuck} onclick={() => { open = false; void studyTimer.act("start"); }}><Icon name="timer" size={15} />Start focus</button>{@render more()}</div>
        {#if settings && studyTimer.result?.settings}<TimerSettings settings={studyTimer.result.settings} />{/if}
      {/if}
    </Popover>
  </div>
{/if}

<style>
  .next {
    position: relative;
    flex: none;
  }
  /* The button stands on the line's left end, over the words' own room. */
  .go {
    position: absolute;
    top: 0;
    left: 0;
    display: grid;
    place-items: center;
    width: 36px;
    height: 34px;
    padding: 0;
    border-radius: var(--r-control);
    background: none;
  }
  .go > span {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
  }
  .go :global(svg path) {
    fill: currentColor;
  }
  .words {
    display: block;
    width: 100%;
    height: 34px;
    padding: 0 8px 0 38px;
    overflow: hidden;
    border-radius: var(--r-control);
    background: none;
    font-size: calc(var(--fs-control) - 1.5px);
    letter-spacing: -0.2px;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .words:is(:hover, [aria-expanded="true"]) {
    background: var(--wash);
  }
  .clock {
    margin-left: 8px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  :is(.go, .words):focus-visible {
    outline-offset: -2px;
  }
  small {
    color: var(--muted);
    font-size: var(--fs-chrome);
  }
  .late {
    color: var(--warning);
  }
  :global(:root body .kitty-popover.next-list) {
    width: 300px;
    padding: 8px;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 8px;
  }
  li.muted {
    padding-block: 8px;
  }
  li button {
    display: flex;
    align-items: baseline;
    flex: 1;
    gap: 10px;
    min-width: 0;
    padding: 8px 0;
    background: none;
    text-align: left;
  }
  li button span {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  li button:hover span {
    color: var(--accent);
  }
  .kind {
    display: grid;
    width: 17px;
    color: var(--muted);
  }
  .controls {
    display: flex;
    gap: 6px;
    padding: 6px 8px;
  }
  .controls > :global(.icon-button) {
    margin-left: auto;
  }
  .wrong {
    margin: 0;
    padding: 8px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
</style>
