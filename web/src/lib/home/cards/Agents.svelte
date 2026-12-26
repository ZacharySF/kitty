<script lang="ts">
  import { rika } from "../../rika/session.svelte";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** The coding agents running now; one that waits for you comes first. */
  let { card, rows, onview }: CardProps = $props();
  const ORDER = ["blocked", "working", "idle", "done"];
  const agents = $derived([...rika.agents].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)));
  const WORD: Record<string, string> = { blocked: "Waiting for you", working: "Working", idle: "Idle", done: "Done" };
</script>

<HomeCard {card} note={agents.length > rows ? `${agents.length - rows} more` : ""} onopen={() => onview("herdr")}>
  {#if agents.length}
    <ul>
      {#each agents.slice(0, rows) as agent (agent.id)}
        <li><button type="button" class="name" title={agent.task} onclick={() => void rika.open(agent)}>{agent.name}</button><small class:waiting={agent.status === "blocked"}>{WORD[agent.status] ?? agent.status}</small></li>
      {/each}
    </ul>
  {:else}<p class="muted">No agents are running.</p>{/if}
</HomeCard>

<style>
  .waiting {
    color: var(--warning);
  }
</style>
