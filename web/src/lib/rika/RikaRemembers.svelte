<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import { api } from "../api";
  import { skillLine, topSkills, type Learning, type LearningsState } from "./learnings";
  import { requestMemory } from "./memoryRequest.svelte";

  /**
   * The Workshop's "Rika remembers" strip: the five skills the postings you act on ask for most, those a confirmed fact
   * backs in full ink, and the way to Rika's Memory. Nothing shows until there is one; `empty`, when given, shows once
   * the answer holds none.
   */
  let { onopen, empty }: { onopen: () => void; empty?: Snippet } = $props();
  let skills = $state<Learning[]>([]);
  let loaded = $state(false);
  onMount(() => {
    void api<LearningsState>("/rika/learnings").then((state) => (skills = topSkills(state.learnings))).catch(() => (skills = []))
      .finally(() => (loaded = true));
  });
</script>

{#if skills.length}
  <div class="remembers" role="group" aria-label="Rika remembers">
    <ul>
      {#each skills as skill (skill.id)}<li class:fact={skill.detail.fact} title={skillLine(skill)}>{skill.text}</li>{/each}
    </ul>
    <button type="button" class="text-button" onclick={() => { requestMemory(); onopen(); }}>Memory</button>
  </div>
{:else if loaded && empty}
  {@render empty()}
{/if}

<style>
  .remembers {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-bottom: 8px;
    margin-bottom: 12px;
    border-bottom: 1px solid var(--hairline);
    font-size: var(--fs-control);
  }
  ul {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    gap: 2px 14px;
    min-width: 0;
    margin: 0;
    padding: 0;
    color: var(--muted);
    list-style: none;
  }
  .fact {
    color: var(--ink);
  }
</style>
