<script lang="ts">
  import { onMount } from "svelte";
  import AgentSkillList from "../AgentSkillList.svelte";
  import AgentSkillsSwitch from "../AgentSkillsSwitch.svelte";
  import type { AgentKind, AgentSkill } from "../agentSkills";
  import { agentSkills } from "../agentSkills.svelte";
  import EmptyState from "../EmptyState.svelte";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import { usePageMenu, useWorkspaceContext } from "../workspaceContext.svelte";
  import type { View } from "../workspace";
  import { AGENT_STATE, sinceLabel, type RikaAgent } from "./rika";
  import { rika } from "./session.svelte";

  /**
   * The Agents tab of Rika's page: a row per worker agent she sees in herdr and Tern, with its state and for how long.
   * A row opens the agent's session; its ⋯ lists the skills it can be given.
   */
  let { onview }: { onview: (next: View) => void } = $props();
  const pane = useWorkspaceContext();
  let now = $state(Date.now());
  /** The agent whose skills show instead of the rows. */
  let showing = $state<string | null>(null);
  let given = $state("");
  const chosen = $derived(rika.agents.find((agent) => agent.id === showing));
  onMount(() => {
    const tick = window.setInterval(() => (now = Date.now()), 5000);
    return () => window.clearInterval(tick);
  });
  $effect(() => {
    if (rika.agents.length) void agentSkills.load();
  });
  usePageMenu(() => [{ label: "Terminals", onselect: () => onview("herdr") }, { label: "All skills", onselect: () => allSkills(chosen?.kind ?? rika.agents[0]?.kind) }]);
  $effect(() => {
    if (!chosen) return;
    pane.setTrail("rika", [{ label: `${chosen.name} skills` }], () => (showing = null));
    return () => pane.clearTrail("rika");
  });

  async function give(agent: RikaAgent, skill: AgentSkill) {
    given = "";
    try {
      given = `Gave ${await rika.giveSkill(agent, skill.path)} to ${agent.name}.`;
    } catch (cause) {
      given = (cause as Error).message;
    }
  }
  function allSkills(kind: string | undefined) {
    agentSkills.focus = (kind && ["omp", "claude", "codex"].includes(kind) ? kind : "omp") as AgentKind;
    onview("agent-skills");
  }
</script>

<section class="page-scroll" aria-label="Agents">
  {#if chosen}
    {@const entry = agentSkills.kind(chosen.kind)}
    <div class="skills">
      {#if entry?.enabled}
        <AgentSkillList kind={entry.kind} skills={entry.skills} used={chosen.now?.skill ? [chosen.now.skill] : []} canOpen={agentSkills.catalog?.can_open ?? false}
          onuse={chosen.status === "done" ? undefined : (skill) => void give(chosen, skill)} />
      {:else if entry}<AgentSkillsSwitch {entry} />
      {:else if !agentSkills.error}<p>{["omp", "claude", "codex"].includes(chosen.kind) ? "Reading its skills…" : "rika! does not know this agent's skills."}</p>{/if}
      {#each [agentSkills.error, given, agentSkills.status].filter(Boolean) as line (line)}<p role="status">{line}</p>{/each}
    </div>
  {:else if rika.agents.length}
    <ul class="row-list">
      {#each rika.agents as agent (agent.id)}
        <li data-state={agent.status}>
          <button type="button" class="open" aria-label={`${agent.name}, ${AGENT_STATE[agent.status]}`} onclick={() => void rika.open(agent)}>
            <span class="what"><b>{agent.name}</b><span>{(agent.status === "blocked" && agent.line) || agent.task || agent.line}</span></span>
            <span class="state">{AGENT_STATE[agent.status]}</span>
            <time>{sinceLabel(now - agent.since)}</time>
          </button>
          <OverflowMenu label={`More for ${agent.name}`} items={[{ label: "Skills", onselect: () => { given = ""; showing = agent.id; } }]} />
        </li>
      {/each}
    </ul>
  {:else}<EmptyState title="No agents running" />{/if}
</section>

<style>
  li[data-state] {
    --tone: var(--subtle);
  }
  .row-list > li {
    padding-block: 0;
    padding-right: 12px;
  }
  .row-list > li::before {
    content: "";
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
    background: var(--tone);
  }
  li[data-state="working"] {
    --tone: var(--accent);
  }
  li[data-state="blocked"] {
    --tone: var(--warning);
  }
  li[data-state="done"] {
    --tone: var(--success);
  }
  .open {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 16px;
    min-width: 0;
    min-height: 58px;
    padding: 0;
    background: none;
    font-size: var(--fs-control);
    text-align: left;
  }
  .open:focus-visible {
    outline-offset: -3px;
  }
  .what {
    display: grid;
    flex: 1;
    gap: 2px;
    min-width: 0;
  }
  .what > * {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  b {
    font-weight: 550;
  }
  .what > span,
  .state,
  time {
    color: var(--muted);
  }
  [data-state="blocked"] .state {
    color: var(--warning);
  }
  time {
    min-width: 4.5em;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .skills {
    max-width: 60rem;
    padding: 14px var(--page-x);
  }
  p {
    margin: 10px 0 0;
    color: var(--muted);
  }
  @media (max-width: 760px) {
    .open {
      gap: 10px;
    }
    time {
      min-width: 0;
    }
  }
</style>
