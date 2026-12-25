<script lang="ts">
  import { onMount } from "svelte";
  import AgentSkillList from "./AgentSkillList.svelte";
  import AgentSkillsSwitch from "./AgentSkillsSwitch.svelte";
  import { AGENT_KINDS, type AgentKind, type NamedFlag } from "./agentSkills";
  import { agentSkills } from "./agentSkills.svelte";
  import Loader from "./Loader.svelte";
  import PageActions from "./PageActions.svelte";
  import { rika } from "./rika/session.svelte";
  import Select from "./ui/Select.svelte";

  /**
   * What each coding agent can use on this machine: its skills, tools and plugins, by name, whether or not an agent
   * is running. The header picks the agent; the first row lets rika! read its folders. A skill a running agent is
   * using says so.
   */
  onMount(() => {
    agentSkills.status = "";
    void agentSkills.load(true);
  });
  const entry = $derived(agentSkills.kind(agentSkills.focus));
  const options = AGENT_KINDS.map((kind) => ({ value: kind, label: { omp: "omp", claude: "Claude", codex: "Codex" }[kind] }));
  const used = $derived(rika.agents.filter((agent) => agent.kind === agentSkills.focus).map((agent) => agent.now?.skill ?? "").filter(Boolean));
</script>

{#snippet names(label: string, items: NamedFlag[])}
  {#if items.length}
    <section aria-label={label}>
      <h2>{label}</h2>
      <ul class="row-list">
        {#each items as item (item.name)}<li><span class="name">{item.name}</span>{#if !item.enabled}<span class="off">Off</span>{/if}</li>{/each}
      </ul>
    </section>
  {/if}
{/snippet}

<PageActions>
  <Select label="Agent" kind="segments" value={agentSkills.focus} {options} onchange={(value) => { agentSkills.status = ""; agentSkills.focus = value as AgentKind; }} />
</PageActions>

<div class="page-fill" role="region" data-fills-window aria-label="Agent skills">
  {#if agentSkills.error}<p class="note problem" role="alert">{agentSkills.error}</p>{/if}
  {#if entry}
    <div class="page-scroll">
      <div class="consent"><AgentSkillsSwitch {entry} /></div>
      {#if entry.enabled}
        <section aria-label="Skills">
          <h2>Skills</h2>
          <AgentSkillList kind={entry.kind} skills={entry.skills} {used} canOpen={agentSkills.catalog!.can_open} />
        </section>
        {@render names("Tools", entry.mcp)}
        {@render names("Plugins", entry.plugins)}
      {/if}
    </div>
    {#if agentSkills.status}<p class="note" role="status">{agentSkills.status}</p>{/if}
  {:else if !agentSkills.error}
    <div class="centre"><Loader kind="view" label="Reading the agents' folders…" /></div>
  {/if}
</div>

<style>
  .page-scroll {
    --list-x: var(--page-x);
  }
  .consent {
    padding: 8px var(--page-x);
    border-bottom: 1px solid var(--hairline);
  }
  h2 {
    margin: 0;
    padding: 24px var(--page-x) 8px;
    border-bottom: 1px solid var(--hairline);
  }
  .name {
    flex: 1;
    min-width: 0;
    font-size: var(--fs-control);
    overflow-wrap: anywhere;
  }
  .off {
    color: var(--subtle);
    font-size: var(--fs-label);
  }
  .note {
    flex: none;
    max-width: none;
    margin: 0;
    padding: 10px var(--page-x);
    border-top: 1px solid var(--hairline);
    color: var(--muted);
    font-size: var(--fs-control);
    overflow-wrap: anywhere;
  }
  .problem {
    border-top: 0;
    border-bottom: 1px solid var(--hairline);
    color: var(--error);
  }
  .centre {
    display: grid;
    flex: 1;
    place-items: center;
  }
  @media (max-width: 760px) {
    .page-fill {
      --page-x: 14px;
    }
  }
</style>
