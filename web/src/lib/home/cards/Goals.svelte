<script lang="ts">
  import { listGoals } from "../../goals/api";
  import { daysLeftLabel, goalHash, percent, type Goal } from "../../goals/goals";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** The goals in progress, nearest date first, each with how far it is. */
  let { card, rows, revision, onview }: CardProps = $props();
  /** With its meter a goal takes a row and a half. */
  const fits = $derived(Math.max(1, Math.floor(rows / 1.5)));
  let goals = $state<Goal[] | null>(null);
  let error = $state("");
  $effect(() => {
    void revision;
    listGoals().then((all) => {
      goals = all.filter((goal) => goal.status === "active").sort((a, b) => (a.target_date ?? "9").localeCompare(b.target_date ?? "9"));
      error = "";
    }, (cause) => (error = (cause as Error).message));
  });
</script>

<HomeCard {card} note={goals && goals.length > fits ? `${goals.length - fits} more` : ""} {error} onopen={() => onview("goals")}>
  {#each goals?.slice(0, fits) ?? [] as goal (goal.id)}
    <a href={goalHash(goal.id)}>
      <span class="name">{goal.title}</span><small>{goal.days_left === null ? `${percent(goal.progress)}%` : daysLeftLabel(goal.days_left)}</small>
      <span class="meter" role="img" aria-label={`${percent(goal.progress)}%`} style:--share={goal.progress}><i></i></span>
    </a>
  {:else}{#if goals}<p class="muted">No goals yet.</p><div class="foot"><button class="button" onclick={() => onview("goals")}>Set one</button></div>{/if}{/each}
</HomeCard>

<style>
  a {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px 10px;
    align-items: baseline;
    padding-block: 3px;
    color: var(--ink);
    text-decoration: none;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  a:hover .name {
    color: var(--accent);
  }
  .meter {
    grid-column: 1 / -1;
  }
</style>
