<script lang="ts">
  import { api } from "../../api";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** Where the applications stand, one bar a stage. */
  let { card, revision, onview }: CardProps = $props();
  const STAGES = [["applied", "Applied"], ["oa", "Assessment"], ["interview", "Interview"], ["offer", "Offer"]] as const;
  let counts = $state<Record<string, number> | null>(null);
  let error = $state("");
  $effect(() => {
    void revision;
    api<{ columns: Record<string, unknown[]> }>("/pipeline").then(({ columns }) => {
      counts = Object.fromEntries(Object.entries(columns).map(([stage, cards]) => [stage, cards.length]));
      error = "";
    }, (cause) => (error = (cause as Error).message));
  });
  const active = $derived(STAGES.reduce((sum, [stage]) => sum + (counts?.[stage] ?? 0), 0));
</script>

<HomeCard {card} note={active ? `${active} active` : ""} {error} onopen={() => onview("pipeline")}>
  {#if active}
    <ul>
      {#each STAGES as [stage, label] (stage)}
        <li><span class="stage">{label}</span><span class="meter" style:--share={(counts?.[stage] ?? 0) / active}><i></i></span><small>{counts?.[stage] ?? 0}</small></li>
      {/each}
    </ul>
  {:else if counts}
    <p class="muted">No applications yet.</p>
    <div class="foot"><button class="button" onclick={() => onview("jobs")}>Find a job</button></div>
  {/if}
</HomeCard>

<style>
  .stage {
    width: 84px;
  }
  .meter {
    flex: 1;
  }
</style>
