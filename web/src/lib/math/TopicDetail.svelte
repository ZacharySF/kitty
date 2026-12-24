<script lang="ts">
  import { isDue, reason, type Topic } from "./graph";
  import { dueIn } from "./review";

  /** The selected topic: where it stands, what it unlocks, and the way into its lesson or review. */
  let { topic, topics, onlesson, onreview }: { topic: Topic; topics: Topic[]; onlesson: (id: string) => void; onreview: (id: string) => void } = $props();
  const byId = $derived(Object.fromEntries(topics.map((item) => [item.id, item])));
  const unlocks = $derived(topics.filter((item) => item.prereqs.includes(topic.id)));
  const due = $derived(isDue(topic, Date.now()));
  const said = $derived(
    topic.state === "locked" ? reason(topic, byId)
      : topic.state === "mastered" ? (topic.due_at ? `Mastered, review ${dueIn(topic.due_at, Date.now())}` : "Mastered")
      : topic.state === "learning" ? `${Math.round((topic.progress ?? 0) * 100)}% learned` : "Ready to learn",
  );
</script>

<section class="detail" aria-label={`${topic.title} details`}>
  <h3>{topic.title}</h3>
  <p class:due data-why>{said}</p>
  {#if topic.state === "learning"}<span class="meter" style:--share={topic.progress ?? 0}><i></i></span>{/if}
  {#if unlocks.length}<p>Unlocks {unlocks.map((item) => item.title).join(", ")}</p>{/if}
  {#if topic.state !== "locked"}
    <div>
      {#if topic.state === "mastered"}
        <button type="button" class="button" onclick={() => onlesson(topic.id)}>Lesson</button>
        <button type="button" class="button primary" onclick={() => onreview(topic.id)}>Review</button>
      {:else}<button type="button" class="button primary" onclick={() => onlesson(topic.id)}>{topic.state === "learning" ? "Continue" : "Start"} the lesson</button>{/if}
    </div>
  {/if}
</section>

<style>
  /* Stays at the panel's foot while the graph above it scrolls. */
  .detail {
    position: sticky;
    bottom: -20px;
    display: grid;
    gap: 8px;
    margin: 0 -20px -20px;
    padding: 16px 20px 20px;
    border-top: 1px solid var(--hairline);
    background: var(--solid-panel);
  }
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: var(--fs-heading);
  }
  p {
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .due {
    color: var(--warning);
  }
  div {
    display: flex;
    gap: 8px;
    margin-top: 6px;
  }
  @media (max-width: 760px) {
    .detail {
      margin-inline: -14px;
      padding-inline: 14px;
    }
  }
</style>
