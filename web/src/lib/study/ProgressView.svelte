<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import DatePicker from "../ui/DatePicker.svelte";
  import OverflowMenu, { type OverflowItem } from "../ui/OverflowMenu.svelte";
  import Popover from "../ui/Popover.svelte";
  import Select from "../ui/Select.svelte";
  import { UNASSIGNED_COLOR, type Collection, type Item, type Workspace } from "./types";

  /**
   * Progress, one row per class (lab Q3 C): each class's period day by day (a month: week by
   * week), a bar toward its weekly goal, the change on the period before and its own Log
   * button, with the daily totals underneath. The header steps through weeks or months,
   * shows the streak and logs study; ⋯ holds every goal.
   */
  let { data, period: requested, date, onnavigate, onedit, onlog }: {
    data: Workspace;
    /** The period asked for; the table follows the loaded one, so a switch never mixes them. */
    period: "week" | "month";
    /** The anchor date being shown; empty for today. */
    date: string;
    onnavigate: (anchor: string, period?: "week" | "month") => void;
    onedit: (kind: Collection, item?: Item, defaults?: Partial<Item>) => void;
    /** Opens Log study; `subjectId` picks the class ("" for unassigned), undefined keeps the default. */
    onlog: (subjectId?: string) => void;
  } = $props();

  const at = (day: string) => new Date(`${day}T12:00:00`);
  const fmt = (day: string, options: Intl.DateTimeFormatOptions) => at(day).toLocaleDateString(undefined, options);
  const addDays = (day: string, count: number) => {
    const next = at(day);
    next.setDate(next.getDate() + count);
    return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
  };
  /** `11h 20m`, `1h 05m`, `45m`, `2h`, `0m` from minutes. */
  const hm = (minutes: number) => {
    const total = Math.round(minutes);
    const hours = Math.floor(total / 60), rest = total % 60;
    return hours ? (rest ? `${hours}h ${String(rest).padStart(2, "0")}m` : `${hours}h`) : `${rest}m`;
  };

  const history = $derived(data.stats.history);
  const period = $derived(history.period);
  const today = $derived(data.stats.today);
  const keyOf = (id: number | null | undefined) => (id == null ? "none" : String(id));

  /** The table's columns: the week's days, or the month split at each Monday. */
  const buckets = $derived.by(() => {
    if (period === "week")
      return history.days.map((day) => ({ key: day.date, label: fmt(day.date, { weekday: "short" }), title: fmt(day.date, { weekday: "long", day: "numeric", month: "long" }), dates: [day.date] }));
    const weeks: { key: string; label: string; title: string; dates: string[] }[] = [];
    for (const day of history.days) {
      if (!weeks.length || at(day.date).getDay() === 1) {
        const label = fmt(day.date, { month: "short", day: "numeric" });
        weeks.push({ key: day.date, label, title: `Week of ${label}`, dates: [] });
      }
      weeks[weeks.length - 1].dates.push(day.date);
    }
    return weeks;
  });
  const nowIndex = $derived(buckets.findIndex((bucket) => bucket.dates.includes(today)));
  /** Minutes per class key, one entry per column. */
  const grid = $derived.by(() => {
    const byDate = new Map(history.days.map((day) => [day.date, day]));
    const out = new Map<string, number[]>();
    buckets.forEach((bucket, index) => {
      for (const day of bucket.dates) for (const part of byDate.get(day)?.subjects ?? []) {
        const key = keyOf(part.id);
        if (!out.has(key)) out.set(key, Array(buckets.length).fill(0));
        out.get(key)![index] += part.seconds / 60;
      }
    });
    return out;
  });
  const columnTotals = $derived(buckets.map((bucket) => bucket.dates.reduce((sum, day) => sum + (history.days.find((item) => item.date === day)?.seconds ?? 0), 0) / 60));
  const total = $derived(history.seconds / 60);
  /** Minutes per class key in the period before the one shown. */
  const before = $derived.by(() => {
    const out = new Map<string, number>();
    for (const day of data.stats.days) if (day.date >= history.previous && day.date < history.start)
      for (const part of day.subjects) out.set(keyOf(part.id), (out.get(keyOf(part.id)) ?? 0) + part.seconds / 60);
    return out;
  });

  /** A month's goal is the weekly goal over its share of weeks. */
  const factor = $derived(period === "week" ? 1 : history.days.length / 7);
  const unscoped = (kind: string) => data.targets.find((item) => item.period === kind && !item.subject_id && !item.project_id);
  const dailyGoal = $derived(unscoped("daily"));
  const classGoal = (id: number | null) => id === null ? undefined
    : data.targets.find((item) => item.period === "weekly" && item.subject_id === id && !item.project_id);

  const rows = $derived.by(() => {
    const list = data.subjects.map((subject) => ({ key: String(subject.id), id: subject.id as number | null, name: subject.name || subject.title || "Subject", tone: subject.color || "var(--subtle)" }));
    if (grid.has("none") || before.has("none")) list.push({ key: "none", id: null, name: "Unassigned", tone: UNASSIGNED_COLOR });
    return list.map((row) => {
      const days = grid.get(row.key) ?? Array(buckets.length).fill(0);
      const target = classGoal(row.id);
      const sum = days.reduce((a, b) => a + b, 0);
      return { ...row, days, target, goal: target ? Math.round((target.minutes || 0) * factor) : 0, total: sum, delta: sum - (before.get(row.key) ?? 0), quiet: !sum && !before.get(row.key) };
    });
  });
  const overall = $derived.by(() => {
    const target = unscoped("weekly");
    return target ? Math.round((target.minutes || 0) * factor) : rows.reduce((sum, row) => sum + row.goal, 0);
  });
  /** Every class bar shares one scale so rows compare: the biggest goal or total, plus headroom. */
  const scale = $derived(Math.max(60, ...rows.map((row) => Math.max(row.goal, row.total))) * 1.08);
  /** A mini bar is full at 90 minutes a day, or 5 hours a week. */
  const cap = $derived(period === "week" ? 90 : 300);
  const signed = (minutes: number) => `${minutes > 0 ? "+" : minutes < 0 ? "−" : ""}${hm(Math.abs(minutes))}`;

  const rangeLabel = $derived.by(() => {
    if (period === "month") return fmt(history.start, { month: "long", year: "numeric" });
    const end = addDays(history.start, 6);
    const sameMonth = history.start.slice(0, 7) === end.slice(0, 7);
    const text = `${fmt(history.start, { month: "short", day: "numeric" })} – ${sameMonth ? Number(end.slice(8)) : fmt(end, { month: "short", day: "numeric" })}`;
    return end.slice(0, 4) === today.slice(0, 4) ? text : `${text}, ${end.slice(0, 4)}`;
  });

  // Jump to date: a full, real date typed or picked moves the view and closes the popover.
  let jumpOpen = $state(false);
  let jumpTo = $state("");
  let jumpPopover = $state<{ close: (refocus?: boolean) => void }>();
  const real = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(at(day).getTime()) && addDays(day, 0) === day;
  function jump(next: string) {
    jumpTo = next;
    if (!real(next)) return;
    // After a picked day's own calendar has closed and refocused, so focus lands on the range.
    setTimeout(() => jumpPopover?.close(true));
    onnavigate(next);
  }

  let reviews = $state<{ done: number; due: number } | null>(null);
  onMount(() => {
    api<{ stats: { due: number; days: { day: string; reviews: number }[] } }>("/flashcards")
      .then((overview) => (reviews = { done: overview.stats.days.find((day) => day.day === data.stats.today)?.reviews || 0, due: overview.stats.due }))
      .catch(() => (reviews = null));
  });

  const newGoal = (defaults: Partial<Item>) => onedit("targets", undefined, defaults);
  const menu = $derived<OverflowItem[]>([
    ...data.targets.map((target) => ({ label: `Edit ${target.title || "goal"}`, onselect: () => onedit("targets", target) })),
    ...(data.targets.length ? [{ separator: true } as const] : []),
    { label: "Add goal", onselect: () => onedit("targets") },
  ]);
  const word = $derived(period === "week" ? "week" : "month");
</script>

<section class="progress" aria-label="Progress">
  <header class="head">
    <Select label="Period" kind="segments" value={requested} onchange={(next) => onnavigate(date || history.start, next as "week" | "month")}
      options={[{ value: "week", label: "Week" }, { value: "month", label: "Month" }]} />
    <span class="step">
      <button type="button" class="btn quiet icon" aria-label={`Previous ${word}`} title={`Previous ${word}`} onclick={() => onnavigate(history.previous)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
      </button>
      <Popover bind:this={jumpPopover} bind:open={jumpOpen} label="Jump to date" onopen={() => (jumpTo = "")}>
        {#snippet trigger(props)}
          <button type="button" class="btn quiet range" aria-label={`${rangeLabel}, jump to date`} title="Jump to date" {...props}>{rangeLabel}</button>
        {/snippet}
        <div class="jump">
          <label for="progress-jump">Jump to date</label>
          <DatePicker id="progress-jump" label="Date" bind:value={() => jumpTo, jump} />
          <button type="button" class="btn" onclick={() => { jumpPopover?.close(true); onnavigate(""); }}>This {word}</button>
        </div>
      </Popover>
      <button type="button" class="btn quiet icon" aria-label={`Next ${word}`} title={`Next ${word}`} onclick={() => onnavigate(history.next)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
      </button>
    </span>
    {#if data.stats.daily_streak}
      <span class="meta" title={`${data.stats.weekly_streak} week streak`}><span class="num">{data.stats.daily_streak}</span> day streak</span>
    {/if}
    {#if reviews && reviews.done + reviews.due}
      <span class="meta" title="Flashcard reviews today"><span class="num">{reviews.done}/{reviews.done + reviews.due}</span> reviews</span>
    {/if}
    <button type="button" class="btn primary push" onclick={() => onlog()}>Log study</button>
    <OverflowMenu label="More progress actions" items={menu} />
  </header>

  <div class="all">
    <div class="all-num">
      <strong class="num" data-testid="progress-total">{hm(total)}</strong>
      {#if overall}<span class="num">of {hm(overall)}</span>{/if}
    </div>
    <div class="all-bar" role="img" aria-label={overall ? `${hm(total)} of ${hm(overall)} this ${word}` : `${hm(total)} this ${word}`}>
      {#each rows as row (row.key)}
        {#if row.total}<i style:width={`${(row.total / Math.max(overall, total)) * 100}%`} style:background={row.tone}></i>{/if}
      {/each}
    </div>
  </div>

  <div class="table" class:month={period === "month"} role="table" aria-label={`${period === "week" ? "Week" : "Month"} by class`} style:--cols={buckets.length}>
    <div class="tr th" role="row">
      <span role="columnheader" class="name">Class</span>
      <div class="days">
        {#each buckets as bucket, index (bucket.key)}
          <span role="columnheader" class="num day" class:now={index === nowIndex} title={bucket.title}>{bucket.label}</span>
        {/each}
      </div>
      <span role="columnheader" class="bar">{period === "week" ? "Week" : "Month"} toward goal</span>
      <span role="columnheader" class="r tot">Total</span>
      <span role="columnheader" class="r last">Last {word}</span>
      <span role="columnheader" class="log"><span class="sr-only">Log</span></span>
    </div>
    {#each rows as row (row.key)}
      <div class="tr" role="row" style:--tone={row.tone}>
        <span role="cell" class="name" title={row.name}><span class="dot"></span><span class="label">{row.name}</span></span>
        <div class="days">
          {#each buckets as bucket, index (bucket.key)}
            {@const minutes = row.days[index]}
            <span role="cell" class="day" class:now={index === nowIndex} title={minutes >= 0.5 ? `${bucket.label}: ${hm(minutes)}` : undefined}>
              {#if minutes >= 0.5}<i style:transform={`scaleY(${Math.max(0.1, Math.min(1, minutes / cap))})`}></i>{:else}<em></em>{/if}
              <span class="sr-only">{minutes >= 0.5 ? hm(minutes) : "none"}</span>
            </span>
          {/each}
        </div>
        <span role="cell" class="bar">
          <span class="track">
            {#each row.days as minutes, index (index)}
              {#if minutes >= 0.5}<i style:width={`${(minutes / scale) * 100}%`}></i>{/if}
            {/each}
          </span>
          {#if row.goal}<span class="goal" data-goal style:left={`${(row.goal / scale) * 100}%`} title={`Goal ${hm(row.goal)}`}></span>{/if}
        </span>
        <span role="cell" class="r num tot">
          <b class:met={row.goal > 0 && row.total >= row.goal}>{hm(row.total)}</b>
          {#if row.target}
            / <button type="button" class="inline" aria-label={`Goal ${hm(row.goal)} for ${row.name}`} title="Edit goal" onclick={() => onedit("targets", row.target)}>{hm(row.goal)}</button>
          {:else if row.id !== null}
            <button type="button" class="inline set" aria-label={`Set goal for ${row.name}`} title={`Set a weekly goal for ${row.name}`}
              onclick={() => newGoal({ title: `${row.name} weekly`, period: "weekly", minutes: 180, subject_id: row.id })}>Set goal</button>
          {/if}
        </span>
        <span role="cell" class="r num last">
          {#if row.quiet}–{:else}<span class:up={row.delta >= 0.5} class:down={row.delta <= -0.5}>{signed(row.delta)}</span>{/if}
        </span>
        <span role="cell" class="log">
          <button type="button" class="btn quiet icon add" aria-label={`Log study for ${row.name}`} title={`Log study for ${row.name}`} onclick={() => onlog(row.key === "none" ? "" : row.key)}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
          </button>
        </span>
      </div>
    {:else}
      <div class="tr lone" role="row">
        <span role="cell" class="lone-cell">Add a class to track its week. <button type="button" class="btn" onclick={() => onedit("subjects")}>Add class</button></span>
      </div>
    {/each}
    <div class="tr foot" role="row">
      <span role="cell" class="name">{period === "week" ? "Daily" : "Weekly"} total</span>
      <div class="days">
        {#each buckets as bucket, index (bucket.key)}
          {@const minutes = columnTotals[index]}
          <span role="cell" class="num day sum" class:now={index === nowIndex}
            class:met={!!dailyGoal && minutes >= (dailyGoal.minutes || 0) * bucket.dates.length}>{minutes >= 0.5 ? hm(minutes) : "–"}</span>
        {/each}
      </div>
      <span role="cell" class="goalnote" aria-colspan="4">
        {#if dailyGoal}Daily goal <button type="button" class="inline num" aria-label={`Daily goal ${hm(dailyGoal.minutes || 0)}`} title="Edit daily goal" onclick={() => onedit("targets", dailyGoal)}>{hm(dailyGoal.minutes || 0)}</button>
        {:else}<button type="button" class="btn" onclick={() => newGoal({ title: "Daily study", period: "daily", minutes: 60 })}>Set daily goal</button>{/if}
      </span>
    </div>
  </div>
</section>

<style>
  /* The Study pane is the surface; Progress sits in it without a box of its own. */
  .progress {
    container: progress / inline-size;
    display: grid;
    gap: 22px;
    min-width: 0;
    color: var(--ink);
    font: 400 var(--fs-control) / 1.4 var(--font-ui);
  }
  .num {
    font-family: var(--font-code);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    min-height: var(--control-h-lg);
  }
  .step {
    display: inline-flex;
    align-items: center;
  }
  .push {
    margin-left: auto;
  }
  .meta {
    padding-left: 14px;
    border-left: 1px solid var(--hairline);
    color: var(--muted);
    font-weight: 500;
    white-space: nowrap;
  }
  .meta .num {
    color: var(--ink);
    font-weight: 600;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: var(--control-h);
    padding: 0 12px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
    background: transparent;
    color: var(--ink);
    font: 500 var(--fs-control) var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
  }
  .btn:hover {
    border-color: var(--border);
    background: color-mix(in srgb, var(--ink) 7%, transparent);
  }
  .btn.primary {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--solid-void);
  }
  .btn.primary:hover {
    background: color-mix(in srgb, var(--ink) 88%, var(--solid-void));
  }
  .btn.quiet {
    border-color: transparent;
    color: var(--muted);
  }
  .btn.quiet:hover {
    color: var(--ink);
  }
  .btn.icon {
    width: var(--control-h);
    padding: 0;
  }
  .btn svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .range {
    min-width: 128px;
    padding: 0 8px;
    color: var(--ink);
    font-weight: 600;
  }
  .jump {
    display: grid;
    gap: 8px;
    width: 220px;
    padding: 10px;
  }
  .jump label {
    color: var(--muted);
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  .jump .btn {
    justify-self: start;
  }

  .all {
    display: grid;
    gap: 10px;
  }
  .all-num {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }
  .all-num strong {
    font-size: 30px;
    font-weight: 600;
    line-height: 1;
  }
  .all-num span {
    color: var(--muted);
    font-size: 14px;
  }
  .all-bar {
    display: flex;
    gap: 2px;
    height: 12px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    overflow: hidden;
  }
  .all-bar i {
    height: 100%;
  }

  .table {
    --col: 46px;
    display: grid;
    min-width: 0;
  }
  .table.month {
    --col: 60px;
  }
  .tr {
    display: grid;
    grid-template-columns: 150px repeat(var(--cols), var(--col)) minmax(0, 1fr) 132px 92px 40px;
    align-items: center;
    column-gap: 6px;
    min-height: 52px;
    border-top: 1px solid var(--hairline);
  }
  .days {
    display: contents;
  }
  .tr.th {
    min-height: 30px;
    border-top: 0;
    color: var(--muted);
    font: 600 var(--fs-label) var(--font-ui);
    white-space: nowrap;
  }
  .th .day {
    height: auto;
    font-weight: 500;
  }
  .th .now {
    color: var(--ink);
    font-weight: 700;
  }
  .r {
    text-align: right;
  }
  .name {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    font-weight: 600;
  }
  .name .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--tone, var(--subtle));
  }
  .day {
    display: flex;
    justify-content: center;
    align-items: flex-end;
    height: 36px;
  }
  .tr:not(.th) .day.now:not(.sum) {
    border-radius: var(--r-item);
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .day i {
    width: 14px;
    height: 32px;
    border-radius: 3px;
    background: var(--tone);
    transform-origin: bottom;
  }
  .day em {
    width: 4px;
    height: 4px;
    margin-bottom: 2px;
    border-radius: 999px;
    background: var(--subtle);
    opacity: 0.6;
  }
  .bar {
    position: relative;
    margin: 0 18px 0 16px;
  }
  .th .bar {
    margin: 0;
  }
  .track {
    display: flex;
    gap: 2px;
    height: 10px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    overflow: hidden;
  }
  .track i {
    height: 100%;
    background: var(--tone);
  }
  .track i:nth-child(even) {
    opacity: 0.72;
  }
  .goal {
    position: absolute;
    top: -5px;
    bottom: -5px;
    width: 2px;
    margin-left: -1px;
    border-radius: 1px;
    background: var(--ink);
  }
  .tot {
    color: var(--muted);
    white-space: nowrap;
  }
  .tot b {
    color: var(--ink);
    font-weight: 600;
  }
  .tot b.met,
  .sum.met {
    color: var(--success);
  }
  .inline {
    min-width: 24px;
    min-height: 24px;
    padding: 0 2px;
    border: 0;
    border-radius: var(--r-item);
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .inline:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 7%, transparent);
  }
  .inline.set {
    margin-left: 6px;
    padding: 0 6px;
    font-family: var(--font-ui);
    font-size: var(--fs-label);
  }
  .last {
    color: var(--muted);
  }
  .up {
    color: var(--success);
  }
  .down {
    color: var(--warning);
  }
  .log {
    display: flex;
    justify-content: flex-end;
  }
  .tr.foot {
    min-height: 44px;
  }
  .foot .name {
    color: var(--muted);
  }
  .sum {
    align-items: center;
    height: auto;
    color: var(--ink);
    font-size: 11px;
    white-space: nowrap;
  }
  .sum.now {
    font-weight: 700;
  }
  .goalnote {
    grid-column: span 4;
    margin-left: 16px;
    color: var(--muted);
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  .goalnote .inline {
    color: var(--ink);
  }
  .tr.lone {
    grid-template-columns: minmax(0, 1fr);
  }
  .lone-cell {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    color: var(--muted);
  }

  /* A pane narrower than the lab's: tighter fixed columns leave the goal bar room. */
  @container progress (max-width: 1100px) {
    .table:not(.month) {
      --col: 40px;
    }
    .tr {
      grid-template-columns: 128px repeat(var(--cols), var(--col)) minmax(0, 1fr) 116px 80px var(--control-h);
    }
    .bar {
      margin: 0 12px 0 10px;
    }
  }
  /* Narrow: each class is its name and Log, then its days, then its bar beside total and change.
     The rows share the table's columns (subgrid), so totals and changes line up. */
  @container progress (max-width: 760px) {
    .table {
      grid-template-columns: minmax(0, 1fr) auto auto;
      column-gap: 10px;
    }
    .tr {
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      row-gap: 8px;
      padding: 10px 0;
    }
    .tr > .name { grid-area: 1 / 1 / 2 / 3; }
    .log { grid-area: 1 / 3; }
    .days {
      grid-area: 2 / 1 / 3 / -1;
      display: grid;
      grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
      gap: 4px;
    }
    .bar { grid-area: 3 / 1; margin: 0 4px 0 0; }
    .tot { grid-area: 3 / 2; }
    .last { grid-area: 3 / 3; }
    .day {
      height: 28px;
    }
    .day i {
      height: 24px;
    }
    .tr.th {
      padding-bottom: 4px;
    }
    /* The header keeps the day names and the column labels; Class and Log stay for screen readers. */
    .th > :is(.name, .log) {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .th .days {
      grid-row: 1;
    }
    .th > :is(.bar, .tot, .last) {
      grid-row: 2;
    }
    .foot .goalnote {
      grid-area: 1 / 2 / 2 / -1;
      margin: 0;
      text-align: right;
    }
    .foot > .name { grid-area: 1 / 1; }
    .tr.lone .lone-cell {
      grid-column: 1 / -1;
    }
    .meta {
      padding-left: 0;
      border-left: 0;
    }
  }
</style>
