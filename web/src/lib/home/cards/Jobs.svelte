<script lang="ts">
  import { api, type Job } from "../../api";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** Jobs found since the last look, the best matches first. */
  let { card, rows, revision, onview, onopenjob }: CardProps = $props();
  let count = $state<number | null>(null);
  let jobs = $state<Job[]>([]);
  let error = $state("");
  $effect(() => {
    void revision;
    Promise.all([
      api<{ counts: { new: number } }>("/career/summary"),
      api<{ jobs: Job[] }>(`/jobs?${new URLSearchParams({ view: "inbox", tier: "A", limit: "12" })}`),
    ]).then(([summary, best]) => { count = summary.counts.new; jobs = best.jobs; error = ""; }, (cause) => (error = (cause as Error).message));
  });
</script>

<HomeCard {card} {error} onopen={() => onview("jobs")}>
  {#if count !== null}
    {#if count}
      <p><span class="figure">{count}</span> <small>new</small></p>
      <ul>{#each jobs.slice(0, Math.max(1, rows - 3)) as job (job.id)}<li><button type="button" class="name" onclick={() => onopenjob(job.id)}>{job.title}</button><small>{job.company}</small></li>{/each}</ul>
    {:else}<p class="muted">Nothing new since you last looked.</p>{/if}
  {/if}
</HomeCard>
