<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import Dialog from "./Dialog.svelte";
  import { GRADES } from "./grades";

  /** The last reviews, newest first; one opens its card, and the latest can be taken back. */
  let { onclose, onopen, onundone }: { onclose: () => void; onopen: (noteId: number) => void; onundone: () => Promise<void> } = $props();
  type Review = { id: number; card_id: number | null; rating: number; reviewed_at: string; mode: string; undone: number };
  let reviews = $state<Review[] | null>(null);
  let busy = $state(false);
  let error = $state("");

  async function load() {
    try { reviews = (await api<{ reviews: Review[] }>("/flashcards/history")).reviews; }
    catch (cause) { error = (cause as Error).message; }
  }
  onMount(load);

  async function undo() {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await api("/flashcards/undo", {});
      await Promise.all([load(), onundone()]);
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  async function open(review: Review) {
    try {
      const { card } = await api<{ card: { note_id: number } }>(`/flashcards/card?id=${review.card_id}`);
      onopen(card.note_id);
      onclose();
    } catch (cause) { error = (cause as Error).message; }
  }
  const when = (at: string) => new Date(at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
</script>

<Dialog title="Review history" {error} {onclose} onsubmit={undo}>
  {#if reviews?.length}
    <ul>
      {#each reviews as review (review.id)}
        {@const grade = GRADES[review.rating - 1]}
        <li class:undone={review.undone}>
          <button type="button" disabled={!review.card_id} onclick={() => open(review)}>
            <i style:background={grade.color}></i><span class="grade">{grade.label}</span><span class="when">{when(review.reviewed_at)}</span>
            <small>{review.undone ? "Undone" : review.mode === "regular" ? "" : "Practice"}</small>
          </button>
        </li>
      {/each}
    </ul>
  {:else if reviews}<p class="muted">No reviews yet.</p>{/if}
  {#snippet actions()}<button type="submit" class="button" disabled={busy || !reviews?.some((review) => !review.undone)}>Undo last review</button>{/snippet}
</Dialog>

<style>
  ul {
    max-height: 420px;
    margin: 0 -10px;
    padding: 0;
    overflow: auto;
    list-style: none;
  }
  li + li {
    border-top: 1px solid var(--hairline);
  }
  li button {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 38px;
    padding: 0 10px;
    background: none;
    font-size: var(--fs-control);
    text-align: left;
  }
  li button:hover:not(:disabled) {
    background: var(--wash);
  }
  i {
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
  }
  .grade {
    width: 64px;
  }
  .when {
    flex: 1;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  small {
    color: var(--subtle);
    font-size: var(--fs-label);
  }
  .undone {
    opacity: 0.55;
  }
  p {
    margin: 0;
  }
</style>
