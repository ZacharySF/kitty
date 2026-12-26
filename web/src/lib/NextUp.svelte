<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "./Icon.svelte";
  import { studyTimer } from "./studyTimer.svelte";
  import { timerAlerts } from "./timerAlerts.svelte";
  import TimerRing from "./TimerRing.svelte";
  import TimerSettings from "./TimerSettings.svelte";
  import Popover from "./ui/Popover.svelte";
  import { upNext } from "./upNext.svelte";
  import { whenLabel, type Row } from "./upNext";
  import type { View } from "./workspace";

  /**
   * The sidebar's one card: the next thing to do (upNext.ts), one press away. Its arrow lists what comes
   * after, starts a focus and holds the timer's settings. While a focus runs the block is that timer, wherever you are.
   */
  let { folded = false, study, revision, onview }: { folded?: boolean; study: boolean; revision: number; onview: (view: View) => void } = $props();
  const SHOWN = 6;
  let open = $state(false);
  let settings = $state(false);
  $effect(() => { if (!open) settings = false; });
  const rows = $derived(upNext.rows.slice(0, SHOWN));
  const first = $derived<Row | undefined>(rows[0]);
  const timer = $derived(study ? studyTimer.result?.timer : undefined);
  const running = $derived(timer !== undefined && timer.status !== "idle");
  const stuck = $derived(studyTimer.busy || studyTimer.offline);
  /** A press or a poll of the timer that failed, until it works again or is dismissed. */
  let seenTrouble = $state("");
  const trouble = $derived(studyTimer.error === seenTrouble ? "" : studyTimer.error);
  $effect(() => { if (!studyTimer.error) seenTrouble = ""; });
  /** What the timer's button would do; folded, that is all there is to press. */
  const turn = $derived(timer?.status === "running" ? "Pause" : "Resume");
  const name = $derived(running ? `${folded ? `${turn} · ` : ""}${studyTimer.phase} ${studyTimer.clock}` : first ? `Next: ${first.title}` : "Start focus");

  onMount(() => {
    const release = [upNext.use(), ...(study ? [studyTimer.use(), timerAlerts.start()] : [])];
    return () => { for (const stop of release) stop(); };
  });
  // What a page saved may change what is next.
  let seen = untrack(() => revision);
  $effect(() => {
    if (revision === seen) return;
    seen = revision;
    untrack(() => void upNext.load());
  });
  $effect(() => {
    if (study && studyTimer.loads) untrack(() => { if (studyTimer.result) void timerAlerts.announce(studyTimer.result); });
  });
  function go(row: Row) {
    open = false;
    upNext.open(row, onview);
  }
  function press() {
    if (running && folded) void studyTimer.act(turn.toLowerCase());
    else if (running) open = true;
    else if (first) go(first);
    else void studyTimer.act("start");
  }
</script>

{#snippet more()}
  <button type="button" class="icon-button" aria-label="Timer settings" title="Timer settings" aria-expanded={settings} onclick={() => (settings = !settings)}><Icon name="settings" size={16} /></button>
{/snippet}
{#if study || first}
  <div class="next" class:folded class:running>
    <button type="button" class="go" title={folded ? name : undefined} aria-label={name} onclick={press}>
      <span class="glyph">
        {#if running && timer}<TimerRing remaining={studyTimer.remaining} total={timer.duration_seconds ?? 0} resting={timer.phase === "short_break"} />
        {:else}<Icon name="play" size={13} />{/if}
      </span>
      <span class="what">
        {#if running}<b>{studyTimer.phase}</b><span class="clock" class:paused={timer?.status === "paused"}>{studyTimer.clock}</span>
        {:else if first}<b>{first.title}</b><small class:late={first.overdue}>{whenLabel(first, upNext.now)}</small>
        {:else}<b>Start focus</b>{/if}
      </span>
    </button>
    {#if running && !folded}
      <button type="button" class="side-button" disabled={stuck} aria-label={turn} onclick={() => studyTimer.act(turn.toLowerCase())}>
        <Icon name={turn === "Pause" ? "pause" : "play"} size={15} /></button>
    {/if}
    {#if !folded}
      <Popover label="What's next" bind:open class="next-list">
        {#snippet trigger(props)}<button type="button" class="side-button" aria-label="What's next" title="What's next" {...props}><Icon name="chevron-down" size={15} /></button>{/snippet}
        {#if running}
          <div class="controls">
            {#if timer?.phase === "short_break"}<button class="button" disabled={stuck} onclick={() => studyTimer.act("skip_break")}>Skip break</button>{/if}
            <button class="button" disabled={stuck} onclick={() => studyTimer.act("stop")}>Stop</button>
            {@render more()}
          </div>
          {#if settings && studyTimer.result?.settings}<TimerSettings settings={studyTimer.result.settings} />{/if}
        {/if}
        <ul>
          {#each rows as row (row.key)}
            <li>
              {#if row.task || row.reminder}<input type="checkbox" aria-label={`Done: ${row.title}`} disabled={upNext.busy.has(row.key)} checked={upNext.busy.has(row.key)} onchange={() => void upNext.finish(row)} />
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
    {/if}
  </div>
  {#if trouble}
    <p class="said" class:beside={folded} role="alert"><span>{trouble}</span>
      <button class="icon-button" aria-label="Dismiss" onclick={() => (seenTrouble = studyTimer.error)}><Icon name="close" size={13} /></button></p>
  {:else if timerAlerts.message}
    <p class="said" class:beside={folded} role="status"><span>{timerAlerts.message}{#if timerAlerts.silent}{" "}<button class="text-button" onclick={() => timerAlerts.ready()}>Turn on sound</button>{/if}</span>
      <button class="icon-button" aria-label="Dismiss" onclick={() => (timerAlerts.message = "")}><Icon name="close" size={13} /></button></p>
  {/if}
{/if}

<style>
  .next {
    display: flex;
    min-width: 0;
    overflow: hidden;
    border-radius: min(12px, var(--r-card));
    background: color-mix(in srgb, var(--accent) 11%, transparent);
    transition: background-color var(--motion-ms, 140ms) ease;
  }
  .next:is(:hover, :focus-within) {
    background: color-mix(in srgb, var(--accent) 17%, transparent);
  }
  .go {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 10px;
    min-width: 0;
    min-height: 54px;
    padding: 9px 4px 9px 10px;
    background: none;
    text-align: left;
  }
  .glyph {
    display: grid;
    place-items: center;
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
  }
  .glyph :global(svg path) {
    fill: currentColor;
  }
  .running .glyph {
    background: none;
    color: var(--accent);
  }
  .what {
    display: grid;
    gap: 1px;
    min-width: 0;
    line-height: 1.25;
  }
  b {
    display: -webkit-box;
    overflow: hidden;
    font-size: var(--fs-control);
    font-weight: 600;
    overflow-wrap: anywhere;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  small {
    color: var(--muted);
    font-size: var(--fs-chrome);
  }
  .late {
    color: var(--warning);
  }
  .clock {
    font-size: 17px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
  }
  .paused {
    color: var(--muted);
  }
  .side-button {
    display: grid;
    place-items: center;
    flex: none;
    width: 30px;
    background: none;
    color: var(--muted);
  }
  .side-button:is(:hover, [aria-expanded="true"]) {
    color: var(--ink);
  }
  .side-button:focus-visible,
  .go:focus-visible {
    outline-offset: -3px;
  }
  .folded .go {
    justify-content: center;
    min-height: 40px;
    padding: 6px 0;
  }
  .folded .what {
    display: none;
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
  .said {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin: 0;
    padding-left: 10px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  /* The folded sidebar has no room for words: they stand beside it, over the page. */
  .beside {
    position: absolute;
    left: calc(100% + var(--gap));
    width: 260px;
    padding: 6px 6px 6px 14px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-card);
    background: var(--solid-raised);
    box-shadow: var(--overlay-shadow);
  }
  .wrong {
    margin: 0;
    padding: 8px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
</style>
