<script lang="ts">
  import HomeWidget from "../../lib/HomeWidget.svelte";
  import { HOME_WIDGETS, isSmall } from "../../lib/home/layout";

  /**
   * One home widget, static: the app's HomeWidget frame (a tile on a colour-coded pane, as
   * Home.svelte's `.slot.toned` draws it) around synthetic content. `editing` adds the
   * handle row and Remove and dims the content, as edit mode does.
   */
  let { widget, tone = null, editing = false, compact = false }: {
    widget: string;
    /** A CSS colour, `var(--c3)`; none draws the hairline-minimal widget. */
    tone?: string | null;
    editing?: boolean;
    /** A rail's short form: title and one line. */
    compact?: boolean;
  } = $props();
  const uid = $props.id();
  const title = $derived(widget === "clock" ? "Sunday, Nov 29" : (HOME_WIDGETS.find((item) => item.id === widget)?.title ?? widget));
  const opens = $derived(["goals", "pipeline", "week", "agenda", "next", "cards"].includes(widget));
  const noop = () => {};
</script>

<div class="slot" class:toned={!!tone} class:editing class:compact data-size={isSmall(widget) ? "small" : null} style:--tone={tone}>
  {#if editing}
    <div class="tools">
      <span class="handle" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16"><path d="M5 3.5h.01M5 8h.01M5 12.5h.01M11 3.5h.01M11 8h.01M11 12.5h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg></span>
      <span class="text-button remove">Remove</span>
    </div>
  {/if}
  <div class="content">
    {#snippet art()}
      {#if widget === "goals"}
        <svg class="ring" viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
          <circle cx="60" cy="60" r="50" fill="none" stroke="color-mix(in srgb, var(--ink) 12%, transparent)" stroke-width="9" />
          <circle cx="60" cy="60" r="50" fill="none" stroke="var(--c1)" stroke-width="9" stroke-linecap="round" stroke-dasharray="110 400" transform="rotate(-90 60 60)" />
          <circle cx="60" cy="60" r="36" fill="none" stroke="color-mix(in srgb, var(--ink) 12%, transparent)" stroke-width="9" />
          <circle cx="60" cy="60" r="36" fill="none" stroke="var(--c2)" stroke-width="9" stroke-linecap="round" stroke-dasharray="34 400" transform="rotate(-90 60 60)" />
        </svg>
      {:else if widget === "pipeline"}
        <div class="bars">
          {#each [["Applied", 6, "--c1"], ["Assessment", 3, "--c2"], ["Interview", 2, "--c4"], ["Offer", 1, "--c3"]] as [label, count, color] (label)}
            <span class="bar"><b>{count}</b><i style:--fill={`var(${color})`} style:--h={`${Number(count) * 14 + 12}px`}></i><small>{label}</small></span>
          {/each}
        </div>
      {:else if widget === "clock"}
        <svg class="dial" viewBox="0 0 100 100" width="110" height="110" aria-hidden="true">
          <circle cx="50" cy="50" r="46" fill="color-mix(in srgb, var(--ink) 5%, transparent)" />
          {#each Array.from({ length: 12 }, (_, index) => index) as index (index)}
            <circle cx={50 + 38 * Math.sin((index * Math.PI) / 6)} cy={50 - 38 * Math.cos((index * Math.PI) / 6)} r={index % 3 ? 1 : 1.8} fill="var(--muted)" />
          {/each}
          <path d="M50 50 L38 32" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" />
          <path d="M50 50 L70 70" stroke="var(--c1)" stroke-width="2" stroke-linecap="round" />
        </svg>
      {/if}
    {/snippet}
    <HomeWidget id={`${uid}-w`} {title} onopen={opens ? noop : undefined} opens={title.toLowerCase()} compact={widget === "clock"} art={!compact && ["goals", "pipeline", "clock"].includes(widget) ? art : undefined}>
      {#if compact}
        <p class="line">
          {#if widget === "agenda"}9:30 Email the lab report
          {:else if widget === "next"}Ch. 7 problem set, due Tue
          {:else if widget === "goals"}Land a summer 2027 internship, 15%
          {:else if widget === "pipeline"}12 active, 2 interviews
          {:else if widget === "week"}3 things on Mon
          {:else if widget === "cards"}18 cards due
          {:else if widget === "focus"}25:00 ready
          {:else if widget === "clock"}10:51 PM
          {:else}Two agents running{/if}
        </p>
      {:else if widget === "agenda"}
        <ul class="rows">
          <li><time>9:30</time>Email the lab report</li>
          <li><time>14:00</time>Quant Research Intern (demo) interview</li>
          <li><time>18:00</time>Gym with Jordan</li>
        </ul>
      {:else if widget === "next"}
        <ul class="rows">
          <li>Ch. 7 problem set<span class="when">Tue</span></li>
          <li>Follow up with Northwind Labs (demo)<span class="when">Wed</span></li>
          <li>Frontend interview deck review<span class="when">Thu</span></li>
        </ul>
      {:else if widget === "goals"}
        <ul class="goals">
          <li><i style:--dot="var(--c1)"></i>Finish the frontend interview deck<small><b>35%</b> 14d left</small></li>
          <li><i style:--dot="var(--c2)"></i>Land a summer 2027 internship<small><b>15%</b> 120d left</small></li>
        </ul>
      {:else if widget === "pipeline"}
        <p class="figure">12</p><p class="sub">active</p>
      {:else if widget === "week"}
        <div class="days">
          {#each [["Sun", 29], ["Mon", 30], ["Tue", 1], ["Wed", 2], ["Thu", 3], ["Fri", 4], ["Sat", 5]] as [day, date], index (day)}
            <span class="day" class:now={index === 0}><small>{day}</small><b>{date}</b></span>
          {/each}
        </div>
        <p class="event">Frontend interview deck review<span class="when">Mon</span></p>
      {:else if widget === "clock"}
        <p class="figure">10:51<small> PM</small></p>
      {:else if widget === "focus"}
        <p class="figure">25:00</p>
        <span class="pill">Start</span>
      {:else if widget === "cards"}
        <p class="figure">18</p><p class="sub">due in Linear algebra</p>
      {:else if widget === "note"}
        <p class="note">Ask about the return offer timeline.<br />Bring the Ch. 7 notes on Tuesday.</p>
      {:else if widget === "agents"}
        <ul class="rows">
          <li>Fix the login redirect<span class="rika-chip" data-state="working"><span class="rika-dot"></span>Working</span></li>
          <li>Tidy the flashcard export<span class="rika-chip" data-state="done"><span class="rika-dot"></span>Done</span></li>
        </ul>
      {:else}
        <pre class="session">$ npm test{"\n"}  41 passing{"\n"}$ git status{"\n"}  2 files changed</pre>
      {/if}
    </HomeWidget>
  </div>
</div>

<style>
  /* Home.svelte's slot and tile rules (scoped there), redrawn for the mocks. */
  .slot {
    --tile-pad: 18px;
    --tile-radius: 22px;
    position: relative;
    min-width: 0;
    flex: 1 1 100%;
  }
  .slot.toned {
    display: flex;
    flex-direction: column;
    min-height: var(--tile-h, 0);
    padding: var(--tile-pad);
    border-radius: var(--tile-radius);
    background:
      linear-gradient(180deg, color-mix(in srgb, var(--ink) 5%, transparent), transparent 42%),
      color-mix(in srgb, var(--tone) 22%, var(--solid-void, var(--canvas)));
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--ink) 9%, transparent);
  }
  :global(:root[data-theme-surface="flat"]) .slot.toned {
    background: color-mix(in srgb, var(--tone) 18%, var(--solid-void, var(--canvas)));
    box-shadow: none;
  }
  .slot.toned[data-size="small"] {
    flex-basis: calc(50% - 10px);
  }
  .slot.compact.toned {
    --tile-pad: 12px;
    min-height: 0;
  }
  .content {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .content > :global(.home-widget) {
    flex: 1 1 auto;
  }
  .slot.toned :global(.home-widget) {
    border-top: 0;
    padding: 0;
  }
  .slot.editing .content {
    opacity: 0.55;
  }
  .tools {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 6px;
  }
  .handle {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    margin-left: -6px;
    color: var(--muted);
  }
  .remove {
    color: var(--ink);
  }
  p {
    margin: 0;
  }
  .line {
    color: var(--muted);
    font-size: 12.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .slot.compact :global(header) {
    padding-bottom: 6px;
  }
  .rows {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 14px;
  }
  .rows li {
    display: flex;
    align-items: baseline;
    gap: 12px;
    min-width: 0;
  }
  .rows time {
    flex: none;
    width: 44px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .when {
    margin-left: auto;
    color: var(--muted);
    font-size: 12.5px;
  }
  .rows .rika-chip {
    margin-left: auto;
  }
  .goals {
    display: grid;
    gap: 14px;
    margin: 16px 0 0;
    padding: 0;
    list-style: none;
    font-size: 14.5px;
  }
  .goals li {
    display: grid;
    grid-template-columns: 10px 1fr;
    column-gap: 10px;
    align-items: center;
  }
  .goals i {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--dot);
  }
  .goals small {
    grid-column: 2;
    color: var(--muted);
    font-size: 12px;
  }
  .goals b {
    color: var(--ink);
  }
  .sub {
    color: var(--muted);
    font-size: 14px;
  }
  .figure small {
    font-size: 0.32em;
    color: var(--muted);
    letter-spacing: 0;
  }
  .bars {
    display: flex;
    gap: 22px;
    align-items: end;
  }
  .bar {
    display: grid;
    justify-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--muted);
  }
  .bar b {
    color: var(--ink);
    font-size: 14px;
  }
  .bar i {
    width: 28px;
    height: 110px;
    border-radius: 999px;
    background:
      linear-gradient(to top, var(--fill) var(--h), transparent var(--h)),
      color-mix(in srgb, var(--ink) 8%, transparent);
  }
  .days {
    display: flex;
    justify-content: space-between;
    gap: 4px;
  }
  .day {
    display: grid;
    justify-items: center;
    gap: 2px;
    min-width: 44px;
    padding: 8px 0;
    border-radius: 999px;
    color: var(--muted);
  }
  .day b {
    font-size: 18px;
    font-weight: 400;
  }
  .day.now {
    background: color-mix(in srgb, var(--ink) 82%, transparent);
    color: var(--solid-void, var(--canvas));
  }
  .event {
    display: flex;
    margin-top: 14px;
    padding-left: 10px;
    border-left: 3px solid var(--c1);
    font-size: 14px;
  }
  .note {
    color: var(--ink);
    font-size: 14px;
    line-height: 1.55;
  }
  .session {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--r-field);
    background: color-mix(in srgb, var(--solid-inset, var(--canvas)) 70%, transparent);
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
  }
  .ring,
  .dial {
    display: block;
  }
</style>
