<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "../api";
  import Popover from "../ui/Popover.svelte";
  import AgentSessionDrawer from "./AgentSessionDrawer.svelte";
  import { GUARANTEE_LABELS, STATE_LABELS, canApply, flipSummary, guaranteeOf, permissions, shortId, type AgentPolicy, type AgentsOverview, type Guarantee, type Simulation } from "./agents";

  /**
   * Settings → Agents: what coding agents may do with your data, in words; the sessions, each opening to its journal;
   * and under More the rules themselves. Simulate replays the journal under the edited rules and lists every decision
   * they would flip; Apply puts exactly what was simulated in force, after a confirmation.
   */
  const FLIPS_SHOWN = 50;
  const SESSIONS_SHOWN = 5;
  /** What each guarantee means for the rows below it. */
  const HOLDS: Record<Guarantee, string> = {
    full: "Agents reach your data only as listed here",
    attribution: "Agents may find a way around this list",
    none: "This computer cannot hold agents to this list",
  };
  const LINE = 20;
  let overview = $state<AgentsOverview | null>(null);
  let error = $state("");
  let selected = $state<string | null>(null);
  let source = $state("");
  /** The rules in force as the server reads them. */
  let policy = $state<AgentPolicy | null>(null);
  let allSessions = $state(false);
  let simulation = $state<Simulation | null>(null);
  /** The source the shown simulation replayed; Apply needs it to equal the editor's text. */
  let simulated = $state<string | null>(null);
  let problems = $state<string[]>([]);
  let busy = $state("");
  let applying = $state(false);
  let allFlips = $state(false);
  let notice = $state("");
  let scrollTop = $state(0);
  let showPurposes = $state(false);
  let showTools = $state(false);

  const active = $derived(overview?.policy.source ?? "");
  const dirty = $derived(!!overview && source !== active);
  const applicable = $derived(!busy && canApply(source, simulated, active));
  const lines = $derived(Math.max(1, source.split("\n").length));
  const applied = $derived(overview?.versions.find((item) => item.version === overview?.policy.version)?.created_at ?? null);
  const flips = $derived(simulation ? (allFlips ? simulation.flips : simulation.flips.slice(0, FLIPS_SHOWN)) : []);
  const names = $derived(new Map((overview?.sessions ?? []).map((session) => [session.id, session.name])));
  const REASONS: Record<string, string> = { replay_window: "Replay window", pinned_citation: "Pinned citations", user_hold: "Holds" };
  /** Where compaction stops and why, as the journal row's tooltip. */
  const retentionDetail = $derived.by(() => {
    if (!overview) return "";
    const { retention } = overview;
    const reasons = Object.entries(retention.reasons).map(([reason, n]) => `${REASONS[reason] ?? reason} ${count(n)}`);
    return [
      retention.floor === null ? "Nothing kept past the History window" : `Kept from op_log seq ${count(retention.floor)}`,
      `Reasons: ${reasons.length ? reasons.join(", ") : "none"}`,
      `Cap ${count(retention.cap)} rows${retention.over_cap.length ? `, ${count(retention.over_cap.length)} released` : ""}`,
    ].join("\n");
  });

  /** The rules in words come from the server's own reading of them: a simulation of the source in force. */
  async function read(text: string) {
    policy = (await api<Simulation>("/agents/policy/simulate", { source: text })).draft;
  }
  async function refresh() {
    try {
      const next = await api<AgentsOverview>("/agents");
      const known = policy && overview?.policy.version === next.policy.version;
      // The editor keeps a draft; it follows the policy only while it shows the policy.
      if (!overview || source === overview.policy.source) source = next.policy.source;
      overview = next;
      if (!known) await read(next.policy.source);
      error = "";
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  onMount(() => void refresh());

  async function run(key: string, work: () => Promise<void>) {
    if (busy) return;
    busy = key;
    notice = "";
    try {
      await work();
      error = "";
    } catch (cause) {
      if (cause instanceof ApiError && cause.problems.length) problems = cause.problems.map(String);
      else error = (cause as Error).message;
    } finally {
      busy = "";
    }
  }
  const simulate = () => run("simulate", async () => {
    const text = source;
    problems = [];
    simulation = null;
    simulated = null;
    allFlips = false;
    simulation = await api<Simulation>("/agents/policy/simulate", { source: text });
    simulated = text;
  });
  const apply = () => run("apply", async () => {
    applying = false;
    problems = [];
    const result = await api<AgentsOverview & { version: number }>("/agents/policy/apply", { source: simulated });
    overview = result;
    source = result.policy.source;
    policy = simulation?.draft ?? null;
    simulation = null;
    simulated = null;
    notice = `Version ${result.version} applied.`;
  });
  function revert() {
    source = active;
    problems = [];
  }

  const stamp = (value: string | null) => {
    const date = new Date(value ?? "");
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  const count = (value: number) => value.toLocaleString("en");
</script>

<section class="set-group" aria-label="What agents may do">
  <div class="set-head"><h2>What agents may do</h2></div>
  {#if overview}
    {@const level = guaranteeOf(overview.host.guarantee)}
    {#if level !== "full"}
      <p class={["set-note", level === "none" ? "bad" : "warn"]} role="note">{HOLDS[level]}{overview.host.open.length ? `: ${overview.host.open.join("; ")}` : ""}.</p>
    {/if}
    {#if policy?.mode === "observe"}<p class="set-note warn" role="note">These rules are only written down, not enforced: agents can reach everything.</p>{/if}
    {#if policy}
      <ul class="rows">
        {#each permissions(policy, Object.keys(overview.purposes)) as item (item.area)}
          <li class="set-row">
            <span class="set-label">{item.area}</span>
            {#if item.except.length}<span class="set-desc">{item.except.map((other) => `${other.agent}: ${other.access.toLowerCase()}`).join(", ")}</span>{/if}
            <span class="set-end"><span class={{ may: item.access !== "No access" }}>{item.access}</span></span>
          </li>
        {/each}
      </ul>
    {/if}
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error} <button type="button" class="text-button" onclick={refresh}>Retry</button></p>{/if}
</section>

{#if overview}
  {@const sessions = allSessions ? overview.sessions : overview.sessions.slice(0, SESSIONS_SHOWN)}
  <section class="set-group" aria-label="Sessions">
    <div class="set-head"><h2>Sessions</h2></div>
    <ul class="rows">
      {#each sessions as session (session.id)}
        {@const level = guaranteeOf(session.guarantee)}
        <li>
          <button type="button" class="set-row session choice" data-state={session.state} aria-label={session.name} aria-expanded={session.id === selected} onclick={() => (selected = session.id)}>
            <span class="set-label">{session.name}</span>
            <span class="set-desc">{STATE_LABELS[session.state] ?? session.state}{#if level !== "full" && session.state !== "refused"}, {GUARANTEE_LABELS[level].toLowerCase()}{/if}{#if session.held}, journal kept{/if}</span>
            <span class="set-end">{stamp(session.created_at)}</span>
          </button>
        </li>
      {:else}<li class="set-row"><span class="set-desc">None yet. Each Agent tab rika! starts appears here.</span></li>{/each}
      {#if overview.sessions.length > sessions.length}
        <li class="set-row"><button type="button" class="text-button" onclick={() => (allSessions = true)}>Show all {overview.sessions.length}</button></li>
      {/if}
    </ul>
  </section>

  <section class="set-group" aria-label="More">
    <details class="set-more">
      <summary>More</summary>
      <section aria-label="Rules">
        <div class="set-row">
          <span class="set-label">Rules</span>
          <span class="set-desc" title={applied ? `Applied ${stamp(applied)}` : undefined}>Version {overview.policy.version}{dirty ? ", edited" : ""}</span>
          <span class="set-end">
            <Popover bind:open={showPurposes} label="Purposes" placement="top-end" focus="panel">
              {#snippet trigger(props)}<button type="button" class="text-button" {...props}>Purposes</button>{/snippet}
              <dl class="pairs">
                {#each Object.entries(overview!.purposes) as [purpose, description] (purpose)}<dt>{purpose}</dt><dd>{description}</dd>{/each}
              </dl>
            </Popover>
            <Popover bind:open={showTools} label="Tools" placement="top-end" focus="panel">
              {#snippet trigger(props)}<button type="button" class="text-button" {...props}>Tools</button>{/snippet}
              <dl class="pairs">
                {#each Object.entries(overview!.tools) as [tool, about] (tool)}<dt>{tool}</dt><dd>{about.op}, {about.scope}</dd>{/each}
              </dl>
            </Popover>
          </span>
        </div>
        <div class="editor">
          <div class="gutter" aria-hidden="true">
            <div style:transform={`translateY(${-scrollTop}px)`}>
              {#each { length: lines } as _, index (index)}<div class="number" style:height={`${LINE}px`}>{index + 1}</div>{/each}
            </div>
          </div>
          <textarea bind:value={source} aria-label="Rules (YAML)" aria-invalid={problems.length > 0} spellcheck="false" autocomplete="off" wrap="off"
            rows={Math.min(Math.max(lines, 8), 22)} oninput={() => (problems = [])} onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}></textarea>
        </div>
        {#if problems.length}
          <ul class="problems" aria-label="Problems in the rules">
            {#each problems as problem (problem)}<li>{problem}</li>{/each}
          </ul>
        {/if}
        <div class="actions">
          {#if notice}<span class="done" role="status">{notice}</span>{/if}
          {#if dirty}<button type="button" class="text-button" disabled={!!busy} onclick={revert}>Revert</button>{/if}
          <button type="button" class="button" disabled={!!busy} onclick={simulate}>{busy === "simulate" ? "Simulating…" : "Simulate"}</button>
          <Popover bind:open={applying} label="Apply these rules?" placement="top-end" class="agent-confirm">
            {#snippet trigger(props)}<button type="button" class="button primary" disabled={!applicable} title={applicable ? undefined : "Simulate the edited rules first"} {...props}
                >{busy === "apply" ? "Applying…" : "Apply"}</button>{/snippet}
            <div class="confirm">
              <strong>Apply as version {(overview.versions[0]?.version ?? 0) + 1}?</strong>
              <p>Agents get these rules on their next access.</p>
              {#if simulation}<p>{flipSummary(simulation)}</p>{/if}
              <div class="confirm-actions">
                <button type="button" class="button" onclick={() => (applying = false)}>Cancel</button>
                <button type="button" class="button primary" onclick={apply}>Apply rules</button>
              </div>
            </div>
          </Popover>
        </div>
        {#if simulation}
          <div class="simulation" class:stale={simulated !== source} role="region" aria-label="Simulation">
            <p class="summary">{flipSummary(simulation)}{#if !simulation.enforced}, not enforced{/if}</p>
            {#if simulated !== source}<p class="summary">Edited since. Simulate again to apply.</p>{/if}
            {#if simulation.flips.length}
              <table aria-label="Changed decisions">
                <thead><tr><th>When</th><th>Agent</th><th>Access</th><th>Block</th><th class="end">Change</th></tr></thead>
                <tbody>
                  {#each flips as flip (flip.id)}
                    <tr>
                      <td class="quiet">{stamp(flip.at)}</td>
                      <td title={flip.session}>{names.get(flip.session) ?? flip.name}</td>
                      <td>{flip.op === "write" ? "Write" : "Read"} {flip.purpose} <span class="quiet">{flip.tool}</span></td>
                      <td class="quiet" title={flip.block_id ?? ""}>{shortId(flip.block_id) || "—"}</td>
                      <td class="end"><span class="quiet">{flip.recorded} →</span> <b class={flip.draft}>{flip.draft}</b></td>
                    </tr>
                  {/each}
                </tbody>
              </table>
              {#if simulation.flips.length > flips.length}<button type="button" class="text-button" onclick={() => (allFlips = true)}>Show all {count(simulation.flips.length)}</button>{/if}
              {#if simulation.truncated}<p class="summary">Listing the first {count(simulation.flips.length)} of {count(simulation.total)}.</p>{/if}
            {/if}
          </div>
        {/if}
      </section>
      <div class="set-row"><span class="set-label">Journal</span><span class="set-desc">{overview.retention.over_cap.length ? "Its oldest rows were let go" : "Kept for the History window"}</span><span class="set-end" title={retentionDetail}>{count(overview.retention.journal_rows)} rows</span></div>
      <div class="set-row"><span class="set-label">This computer</span><span class="set-desc">{overview.host.kernel}, Landlock {overview.host.abi ? `ABI ${overview.host.abi}` : "not available"}</span><span class="set-end">{GUARANTEE_LABELS[guaranteeOf(overview.host.guarantee)]}</span></div>
    </details>
  </section>
{/if}

{#if selected && overview}
  <AgentSessionDrawer id={selected} purposes={overview.purposes} onclose={() => (selected = null)} onchange={() => void refresh()} />
{/if}

<style>
  .may {
    color: var(--ink);
  }
  :global(:root .settings-rows) button.session {
    width: calc(100% + 2 * var(--br-panel-p));
    background: none;
    color: inherit;
    font: inherit;
    font-size: var(--fs-control);
    text-align: left;
  }
  button.session:focus-visible {
    outline-offset: -2px;
  }
  button.session:is([data-state="ended"], [data-state="refused"], [data-state="expired"]) .set-label {
    color: var(--muted);
  }
  .editor {
    display: flex;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--hairline);
    border-radius: var(--r-field);
    background: var(--sunk);
    font: 12.5px / 20px var(--font-code);
  }
  .gutter {
    flex: none;
    min-width: 3.2em;
    padding: 8px 6px 8px 0;
    overflow: hidden;
    border-right: 1px solid var(--hairline);
    color: var(--subtle);
    text-align: right;
    user-select: none;
  }
  :global(:root body) .editor textarea {
    flex: 1;
    min-width: 0;
    padding: 8px;
    border: 0;
    border-radius: 0;
    outline: none;
    resize: vertical;
    background: none;
    font: inherit;
    white-space: pre;
    overflow: auto;
    tab-size: 2;
  }
  .editor:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .problems {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 8px 0 0;
    color: var(--error);
    font-size: var(--fs-label);
    list-style: none;
  }
  .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    padding: 10px 0 12px;
  }
  .done {
    margin-right: auto;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .simulation {
    padding-bottom: 12px;
    overflow-x: auto;
  }
  .stale table {
    opacity: 0.55;
  }
  .summary {
    margin: 0 0 6px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--fs-label);
  }
  :is(th, td) {
    padding: 7px 10px 7px 0;
    text-align: left;
    white-space: nowrap;
  }
  th {
    color: var(--muted);
    font-weight: 500;
  }
  td {
    border-top: 1px solid var(--hairline);
    font-variant-numeric: tabular-nums;
  }
  :is(th, td).end {
    padding-right: 0;
    text-align: right;
  }
  .quiet {
    color: var(--muted);
  }
  b.deny {
    color: var(--error);
  }
  b.allow {
    color: var(--success);
  }
  .pairs {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 4px 16px;
    margin: 0;
    padding: 6px 8px;
    font-size: var(--fs-label);
  }
  .pairs dd {
    margin: 0;
    color: var(--muted);
  }
  .confirm {
    display: grid;
    gap: 6px;
    max-width: 280px;
    padding: 8px;
  }
  .confirm p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
    margin-top: 4px;
  }
</style>
