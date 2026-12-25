<script lang="ts">
  import type { AgentKind, AgentSkill } from "./agentSkills";
  import { agentSkills } from "./agentSkills.svelte";

  /**
   * One agent kind's skills, a row each: name, description, whether a running agent is using it, and on hover what can
   * be done with its SKILL.md. Opening it needs the desktop app's opener; a plain website offers its path only.
   * `--list-x` is the rows' own side padding, for a list that runs to a page's edges.
   */
  let { kind, skills, used = [], canOpen, onuse }: {
    kind: AgentKind;
    skills: AgentSkill[];
    used?: string[];
    canOpen: boolean;
    /** Given for a running agent: "Use" hands the skill to it (the keyboard's way to do the drag). */
    onuse?: (skill: AgentSkill) => void;
  } = $props();
</script>

{#if skills.length}
  <ul class="skill-list">
    {#each skills as skill (skill.name)}
      <li data-skill={skill.name}>
        <span class="name">{skill.name}{#if used.includes(skill.name)}<em>In use</em>{/if}</span>
        <span class="desc" title={skill.description}>{skill.description}</span>
        <span class="end">
          {#if onuse}<button type="button" aria-label={`Use ${skill.name} in this session`} onclick={() => onuse(skill)}>Use</button>{/if}
          {#if canOpen}<button type="button" aria-label={`Open ${skill.name}'s SKILL.md`} onclick={() => agentSkills.open(kind, skill.path)}>Open</button>{/if}
          <button type="button" aria-label={`Copy the path of ${skill.name}'s SKILL.md`} title={skill.path} onclick={() => agentSkills.copy(skill.path)}>Copy path</button>
        </span>
      </li>
    {/each}
  </ul>
{:else}
  <p class="empty">No skills in its folders.</p>
{/if}

<style>
  .skill-list {
    container-type: inline-size;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0 16px;
    padding: 8px var(--list-x, 0px);
    border-bottom: 1px solid var(--hairline);
    font-size: var(--fs-control);
  }
  li:hover {
    background: var(--wash);
  }
  .name {
    color: var(--ink);
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  em {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: 10px;
    color: var(--muted);
    font-size: var(--fs-label);
    font-style: normal;
    font-weight: 400;
  }
  em::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
    background: var(--accent);
  }
  .desc {
    min-width: 0;
    overflow: hidden;
    color: var(--muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .end {
    display: flex;
    grid-area: 1 / 2 / 3;
    gap: 14px;
  }
  .end button {
    min-height: 30px;
    padding: 0;
    background: none;
    color: var(--muted);
    font-weight: 500;
    white-space: nowrap;
  }
  .end button:hover {
    color: var(--ink);
  }
  /* With room, one line: the name, what it does, and the actions at the right while pointed at. */
  @container (min-width: 620px) {
    li {
      grid-template-columns: minmax(160px, 240px) minmax(0, 1fr) auto;
      min-height: 46px;
    }
    .end {
      grid-area: auto;
      opacity: 0;
    }
    li:is(:hover, :focus-within) .end {
      opacity: 1;
    }
  }
  @media (hover: none) {
    li .end {
      opacity: 1;
    }
  }
  .empty {
    margin: 0;
    padding: 12px var(--list-x, 0px);
    color: var(--muted);
    font-size: var(--fs-control);
  }
</style>
