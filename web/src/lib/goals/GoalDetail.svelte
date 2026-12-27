<script lang="ts">
  import Icon from "../Icon.svelte";
  import { activeModules } from "../modules.svelte";
  import OverflowMenu, { type OverflowItem } from "../ui/OverflowMenu.svelte";
  import { decideMatch, deleteGoal, linkItem, loadGoal, setMeasure, unlinkItem, updateGoal } from "./api";
  import {
    KIND_LABEL, amount, dayLabel, fitLabel, goalState, linkKey, measureFraction, measureTarget, measureText, percent,
    type Goal, type GoalPart, type GoalStatus, type Id, type LinkKind, type Linkable, type Match, type Measure,
  } from "./goals";
  import LinkPicker from "./LinkPicker.svelte";

  /** The open goal: how far it is, why, what measures it, what is linked to it and what Rika found for it. */
  let { goal, onchange, ondeleted, onedit, onopen, onback }: {
    goal: Goal;
    onchange: (goal: Goal) => void;
    ondeleted: (id: Id) => void;
    /** Opens the form, at one of the parts it keeps folded when `part` names it. */
    onedit: (part?: GoalPart) => void;
    /** Opens a linked item or a find in its own page. */
    onopen: (item: { kind: LinkKind; ref: string; view: string | null }) => void;
    /** Back to the list, on a phone. */
    onback: () => void;
  } = $props();

  /** Rika's finds show this many until asked for all. */
  const FEW = 4;
  let busy = $state(false);
  let error = $state("");
  let allFinds = $state(false);
  /** A math topic shows while Math is on; the link stays either way. */
  const links = $derived((goal.links ?? []).filter((item) => item.kind !== "math_topic" || activeModules.enabled.includes("math")));
  const finds = $derived((goal.suggestions ?? []).filter((match) => match.status === "new"));
  const linked = $derived(new Set(links.map(linkKey)));
  const standing = $derived(goalState(goal));
  const menu = $derived<OverflowItem[]>([
    { label: "Edit", icon: "edit", onselect: () => onedit() },
    ...(goal.status === "active"
      ? [{ label: "Mark done", icon: "check", onselect: () => void become("done") }, { label: "Pause", icon: "pause", onselect: () => void become("paused") }]
      : [{ label: goal.status === "paused" ? "Resume" : goal.status === "done" ? "Reopen" : "Restore", icon: "play", onselect: () => void become("active") }]),
    { separator: true },
    ...(goal.status === "dropped" ? [] : [{ label: "Archive", icon: "memory", onselect: () => void become("dropped") }]),
    { label: "Delete", icon: "trash", danger: true, onselect: () => void remove() },
  ]);

  /** Runs one change; the answer replaces the goal. False when it was refused. */
  async function run(work: () => Promise<Goal>): Promise<boolean> {
    busy = true;
    error = "";
    try {
      onchange(await work());
      return true;
    } catch (cause) {
      await refused(cause);
      return false;
    } finally {
      busy = false;
    }
  }
  /** Says why; a goal that changed somewhere else (409) is shown as it is now. */
  async function refused(cause: unknown) {
    const failure = cause as Error & { status?: number };
    error = failure.message;
    if (failure.status !== 409) return;
    try { onchange(await loadGoal(goal.id)); error = "This goal changed somewhere else and has been reloaded. Try again."; } catch { /* The refusal is already on screen. */ }
  }
  const become = (status: GoalStatus) => run(() => updateGoal(goal.id, { revision: goal.revision, status }));
  async function remove() {
    if (busy || !window.confirm(`Delete “${goal.title}”?`)) return;
    busy = true;
    error = "";
    try {
      await deleteGoal(goal.id, goal.revision);
      ondeleted(goal.id);
    } catch (cause) {
      await refused(cause);
    } finally {
      busy = false;
    }
  }
  function update(measure: Measure, input: HTMLInputElement) {
    const value = Number(input.value);
    if (!input.value.trim() || !Number.isFinite(value) || value < 0) {
      input.value = amount(measure.current);
      error = `“${measure.label}” needs an amount of 0 or more.`;
      return;
    }
    if (value !== measure.current) void run(() => setMeasure(goal.id, measure.id, value));
  }
  const decide = (match: Match, decision: "link" | "dismiss") => run(() => decideMatch(match.id, decision));
  const link = (item: Linkable) => run(() => linkItem(goal.id, item.kind, item.ref));
</script>

<article class="open-goal" aria-labelledby={`goal-${goal.id}`}>
  <header>
    <button type="button" class="icon-button back" aria-label="All goals" title="All goals" onclick={onback}><Icon name="chevron-right" size={18} /></button>
    <h2 id={`goal-${goal.id}`}>{goal.title}</h2>
    <OverflowMenu items={menu} label="Goal actions" />
  </header>
  {#if goal.target_date || standing}
    <p class="facts">
      {#if goal.target_date}<span>Due {dayLabel(goal.target_date)}</span>{/if}
      {#if standing}<span class="state" style:--tone={standing.tone}>{standing.label}</span>{/if}
    </p>
  {/if}
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if goal.measures.length || goal.status === "done"}
    <div class="progress" role="img" aria-label={`${percent(goal.progress)}% of the way`}>
      <span class="figure">{percent(goal.progress)}%</span>
      <span class="meter" style:--share={goal.progress}><i></i></span>
    </div>
  {/if}

  <section aria-labelledby={`goal-${goal.id}-why`}>
    <h3 class="section-head" id={`goal-${goal.id}-why`}>Why</h3>
    {#if goal.why}<p class="why">{goal.why}</p>
    {:else}<button type="button" class="text-button add" onclick={() => onedit("why")}><Icon name="plus" size={14} />Add why</button>{/if}
  </section>

  <section aria-labelledby={`goal-${goal.id}-measures`}>
    <div class="top">
      <h3 class="section-head" id={`goal-${goal.id}-measures`}>Measures</h3>
      {#if goal.measures.length}<button type="button" class="icon-button" aria-label="Add measure" title="Add measure" onclick={() => onedit("measures")}><Icon name="plus" size={15} /></button>{/if}
    </div>
    {#if goal.measures.length}
      <ul>
        {#each goal.measures as measure (measure.id)}
          <li class="measure">
            <span class="name">{measure.label}</span>
            <span class="meter" role="progressbar" aria-label={measure.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(measureFraction(measure))}
              aria-valuetext={measureText(measure)} style:--share={measureFraction(measure)}><i></i></span>
            {#if measure.auto}
              <span class="amount" title={measure.computed ? "Counted from what is linked" : "Counted since the goal was set"}>{measureText(measure)}</span>
            {:else}
              <span class="amount">
                <input type="number" min="0" step="any" inputmode="decimal" value={amount(measure.current)} disabled={busy}
                  aria-label={`${measure.label}: amount so far`} onchange={(event) => update(measure, event.currentTarget)} />
                / {measureTarget(measure)}
              </span>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}<button type="button" class="text-button add" onclick={() => onedit("measures")}><Icon name="plus" size={14} />Add measure</button>{/if}
  </section>

  <section aria-labelledby={`goal-${goal.id}-linked`}>
    <div class="top">
      <h3 class="section-head" id={`goal-${goal.id}-linked`}>Linked</h3>
      {#if links.length}<LinkPicker {linked} onpick={link} compact />{/if}
    </div>
    {#if links.length}
      <ul>
        {#each links as item (linkKey(item))}
          <li>
            <span class="kind">{KIND_LABEL[item.kind] ?? item.kind}</span>
            <button type="button" class="open" disabled={item.missing} onclick={() => onopen(item)}><b>{item.title}</b><small>{item.missing ? "No longer exists" : item.detail}</small></button>
            <button type="button" class="icon-button unlink" aria-label={`Unlink ${item.title}`} title="Unlink" disabled={busy}
              onclick={() => run(() => unlinkItem(goal.id, item.kind, item.ref))}><Icon name="close" size={14} /></button>
          </li>
        {/each}
      </ul>
    {:else}<LinkPicker {linked} onpick={link} />{/if}
  </section>

  {#if finds.length}
    <section aria-labelledby={`goal-${goal.id}-found`}>
      <h3 class="section-head" id={`goal-${goal.id}-found`}>Rika found</h3>
      <ul>
        {#each allFinds ? finds : finds.slice(0, FEW) as match (match.id)}
          <li>
            <span class="kind">{KIND_LABEL[match.kind]}</span>
            <button type="button" class="open" onclick={() => onopen(match)}><b>{match.title}</b><small class:soon={match.urgent}>{[match.detail, fitLabel(match)].filter(Boolean).join(" · ")}</small></button>
            <button type="button" class="button" aria-label={`Link ${match.title}`} disabled={busy} onclick={() => decide(match, "link")}>Link</button>
            <button type="button" class="icon-button" aria-label={`Dismiss ${match.title}`} title="Dismiss" disabled={busy} onclick={() => decide(match, "dismiss")}><Icon name="close" size={14} /></button>
          </li>
        {/each}
      </ul>
      {#if finds.length > FEW}<button type="button" class="text-button add" aria-expanded={allFinds} onclick={() => (allFinds = !allFinds)}>{allFinds ? "Show fewer" : "Show all"}</button>{/if}
    </section>
  {/if}
</article>

<style>
  .open-goal {
    display: grid;
    gap: 28px;
    max-width: 820px;
    padding: 22px 32px 48px;
    animation: goal-in var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  @keyframes goal-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }
  header {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }
  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding-block: 4px;
    font-size: var(--fs-title);
    overflow-wrap: anywhere;
  }
  .back {
    display: none;
    margin-left: -8px;
    transform: scaleX(-1);
  }
  /* Icon buttons end on the hairlines' edge, by their glyph. */
  :is(header, .top) > :global(.icon-button:not(.back)),
  li > .icon-button {
    margin-right: -8px;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 16px;
    margin: -24px 0 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .state {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    color: var(--ink);
  }
  .state::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
    background: var(--tone);
  }
  .error-banner {
    margin: 0;
  }
  .progress {
    display: grid;
    gap: 14px;
  }
  .figure {
    font-size: 60px;
  }
  .progress .meter {
    height: 14px;
  }
  section {
    display: grid;
    gap: 6px;
    min-width: 0;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--control-h);
  }
  h3 {
    min-height: var(--control-h);
    margin: 0;
  }
  .why {
    max-width: 68ch;
    margin: 0;
    line-height: 1.55;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .add {
    justify-self: start;
    color: var(--muted);
  }
  .add:hover:not(:disabled) {
    color: var(--ink);
    text-decoration: none;
  }
  ul {
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--hairline);
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 46px;
    padding-block: 7px;
    border-bottom: 1px solid var(--hairline);
    font-size: var(--fs-control);
  }
  .measure {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 150px;
    gap: 6px 18px;
  }
  .name {
    overflow-wrap: anywhere;
  }
  .amount {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 7px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .amount input {
    width: 58px;
    padding-inline: 8px;
    appearance: textfield;
    text-align: right;
  }
  .amount input::-webkit-inner-spin-button {
    display: none;
  }
  .kind {
    flex: none;
    width: 76px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .open {
    display: flex;
    flex: 1;
    align-items: baseline;
    justify-content: space-between;
    gap: 2px 14px;
    min-width: 0;
    min-height: 30px;
    padding: 5px 0;
    background: none;
    text-align: left;
  }
  .open b {
    overflow: hidden;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .open:hover:not(:disabled) b {
    color: var(--accent);
  }
  .open small {
    flex: none;
    max-width: 45%;
    overflow: hidden;
    color: var(--muted);
    font-size: var(--fs-label);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .open small.soon {
    color: var(--warning);
  }
  .unlink {
    opacity: 0;
  }
  li:is(:hover, :focus-within) .unlink {
    opacity: 1;
  }
  @media (hover: none) {
    .unlink {
      opacity: 1;
    }
  }
  @media (max-width: 760px) {
    .open-goal {
      padding: 14px 14px 32px;
    }
    .back {
      display: inline-grid;
    }
    .measure {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .measure .meter {
      grid-row: 2;
      grid-column: 1 / -1;
    }
    .kind {
      display: none;
    }
    .open {
      flex-direction: column;
      justify-content: flex-start;
    }
    .open :is(b, small) {
      max-width: 100%;
    }
  }
</style>
