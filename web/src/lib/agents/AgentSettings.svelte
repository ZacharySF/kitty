<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "../api";
  import Act from "../settings/Act.svelte";
  import More from "../settings/More.svelte";
  import Row from "../settings/Row.svelte";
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
  const LINE = 24;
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
  let allFlips = $state(false);
  let notice = $state("");
  let scrollTop = $state(0);
  /** Which list is open under the rules: what a rule can name. */
  let listing = $state<"" | "purposes" | "tools">("");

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
  {#if overview}
    {@const level = guaranteeOf(overview.host.guarantee)}
    <h2>What agents may do</h2>
    {#if level !== "full"}
      <p class={["set-note", level === "none" ? "bad" : "warn"]} role="note">{HOLDS[level]}{overview.host.open.length ? `: ${overview.host.open.join("; ")}` : ""}.</p>
    {/if}
    {#if policy?.mode === "observe"}<p class="set-note warn" role="note">These rules are only written down, not enforced: agents can reach everything.</p>{/if}
    {#if policy}
      <ul>
        {#each permissions(policy, Object.keys(overview.purposes)) as item (item.area)}
          <li><Row label={item.area}><span class="is">{item.access.toLowerCase()}</span>{#if item.except.length}, {item.except.map((other) => `${other.agent} ${other.access.toLowerCase()}`).join(", ")}{/if}</Row></li>
        {/each}
      </ul>
    {/if}
  {/if}
  {#if error}<Row><span class="bad" role="alert">{error}</span>, <Act label="try again" onact={refresh} /></Row>{/if}
</section>

{#if overview}
  {@const sessions = allSessions ? overview.sessions : overview.sessions.slice(0, SESSIONS_SHOWN)}
  <section class="set-group" aria-label="Sessions">
    {#if sessions.length}
      <h2>Sessions</h2>
      <ul>
        {#each sessions as session (session.id)}
          {@const level = guaranteeOf(session.guarantee)}
          <li data-state={session.state}><Row><Act label={session.name} expanded={session.id === selected} onact={() => (selected = session.id)} /> {(STATE_LABELS[session.state] ?? session.state).toLowerCase()}{#if level !== "full" && session.state !== "refused"}, {GUARANTEE_LABELS[level].toLowerCase()}{/if}{#if session.held}, journal kept{/if}, {stamp(session.created_at)}</Row></li>
        {/each}
        {#if overview.sessions.length > sessions.length}<li><Row><Act label={`all ${overview.sessions.length}`} name={`Show all ${overview.sessions.length}`} onact={() => (allSessions = true)} /></Row></li>{/if}
      </ul>
    {:else}<Row label="Sessions"><span class="is">none yet</span></Row>{/if}
  </section>
{/if}

<More>
  {#if overview}
    <section class="set-group" aria-label="Rules">
      <Row label="Rules" title={applied ? `Applied ${stamp(applied)}` : undefined}>
        <span class="is">version {overview.policy.version}{dirty ? ", edited" : ""}</span>, {#each ["purposes", "tools"] as const as list (list)}<Act label={list} name={list === "tools" ? "Tools" : "Purposes"} expanded={listing === list} onact={() => (listing = listing === list ? "" : list)} />,{" "}{/each}<Act label={busy === "simulate" ? "simulating" : "simulate"} name="Simulate" disabled={!!busy} onact={simulate} />, <Act label={busy === "apply" ? "applying" : "apply"} name="Apply" disabled={!applicable} title={applicable ? undefined : "Simulate the edited rules first"} note={simulation ? `Agents get version ${(overview.versions[0]?.version ?? 0) + 1} on their next access. ${flipSummary(simulation)}.` : ""} onact={apply} />{#if dirty}, <Act label="revert" name="Revert" disabled={!!busy} onact={revert} />{/if}
      </Row>
      {#if listing}
        <dl class="set-note" aria-label={listing === "tools" ? "Tools" : "Purposes"}>
          {#each Object.entries(listing === "tools" ? overview.tools : overview.purposes) as [name, about] (name)}<dt class="is">{name}</dt><dd>{typeof about === "string" ? about : `${about.op}, ${about.scope}`}</dd>{/each}
        </dl>
      {/if}
      {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
      {#if problems.length}<ul class="bad" aria-label="Problems in the rules">{#each problems as problem (problem)}<li class="set-note bad">{problem}</li>{/each}</ul>{/if}
      <div class="editor">
        <div class="gutter" aria-hidden="true">
          <div style:transform={`translateY(${-scrollTop}px)`}>{#each { length: lines } as _, index (index)}<div style:height={`${LINE}px`}>{index + 1}</div>{/each}</div>
        </div>
        <textarea class="set-writing" bind:value={source} aria-label="Rules (YAML)" aria-invalid={problems.length > 0} spellcheck="false" autocomplete="off" wrap="off"
          rows={Math.min(Math.max(lines, 8), 22)} oninput={() => (problems = [])} onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}></textarea>
      </div>
      {#if simulation}
        <div class={{ stale: simulated !== source }} role="region" aria-label="Simulation">
          <p class="set-note">{flipSummary(simulation)}{#if !simulation.enforced}, not enforced{/if}{#if simulated !== source}. Edited since: simulate again to apply{/if}.</p>
          {#if simulation.flips.length}
            <table class="set-note" aria-label="Changed decisions">
              <thead><tr><th>When</th><th>Agent</th><th>Access</th><th>Block</th><th>Change</th></tr></thead>
              <tbody>
                {#each flips as flip (flip.id)}
                  <tr>
                    <td>{stamp(flip.at)}</td>
                    <td class="is" title={flip.session}>{names.get(flip.session) ?? flip.name}</td>
                    <td><span class="is">{flip.op === "write" ? "Write" : "Read"} {flip.purpose}</span> {flip.tool}</td>
                    <td title={flip.block_id ?? ""}>{shortId(flip.block_id) || "none"}</td>
                    <td>{flip.recorded} → <b class={flip.draft}>{flip.draft}</b></td>
                  </tr>
                {/each}
              </tbody>
            </table>
            {#if simulation.flips.length > flips.length}<Row><Act label={`all ${count(simulation.flips.length)}`} name={`Show all ${count(simulation.flips.length)}`} onact={() => (allFlips = true)} /></Row>{/if}
            {#if simulation.truncated}<p class="set-note">The first {count(simulation.flips.length)} of {count(simulation.total)}.</p>{/if}
          {/if}
        </div>
      {/if}
    </section>
    <section class="set-group" aria-label="Journal and computer">
      <Row label="Journal" title={retentionDetail}><span class="is">{count(overview.retention.journal_rows)} rows</span>{#if overview.retention.over_cap.length}, its oldest were let go{/if}</Row>
      <Row label="This computer"><span class="is">{GUARANTEE_LABELS[guaranteeOf(overview.host.guarantee)].toLowerCase()}</span>, {overview.host.kernel}, Landlock {overview.host.abi ? `ABI ${overview.host.abi}` : "not available"}</Row>
    </section>
  {/if}
</More>

{#if selected && overview}
  <AgentSessionDrawer id={selected} purposes={overview.purposes} onclose={() => (selected = null)} onchange={() => void refresh()} />
{/if}

<style>
  .editor {
    display: flex;
    min-width: 0;
    margin-block: 0.5em;
    font: 15px / 24px var(--font-code);
  }
  .gutter {
    flex: none;
    min-width: 2.4em;
    overflow: hidden;
    user-select: none;
  }
  :global(:root:root:root .settings-rows) .editor textarea {
    flex: 1;
    min-height: 0;
    padding: 0;
    font: inherit;
    white-space: pre;
    overflow: auto;
    tab-size: 2;
    field-sizing: fixed;
  }
  .stale table {
    opacity: 0.55;
  }
  [role="region"] {
    overflow-x: auto;
  }
  :is(th, td) {
    padding: 0 1.2em 0 0;
    font-weight: 400;
    text-align: left;
    white-space: nowrap;
  }
  b {
    font-weight: 500;
  }
  b.deny {
    color: var(--error);
  }
  b.allow {
    color: var(--success);
  }
  dl {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 0 1.2em;
  }
  dd {
    margin: 0;
  }
</style>
