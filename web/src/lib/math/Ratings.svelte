<script lang="ts">
  import { GRADES } from "../flashcards/grades";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import type { Rating } from "./api";

  /**
   * Again, Hard, Good, Easy for a review you graded yourself. With `keys`, 1–4 rate too (the one problem in the middle
   * of the page owns them; the copy in Books leaves them alone).
   */
  let { busy = false, keys = false, label = "Rate it", onrate }: { busy?: boolean; keys?: boolean; label?: string; onrate: (rating: Rating) => void } = $props();
  const pane = useWorkspaceContext();

  function onkey(event: KeyboardEvent) {
    if (!keys || busy || !pane.active || event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.defaultPrevented) return;
    if ((event.target as HTMLElement | null)?.closest("input,textarea,select,math-field,[contenteditable=true],[role=dialog]")) return;
    const rating = GRADES.find((item) => String(item.n) === event.key);
    if (!rating) return;
    event.preventDefault();
    onrate(rating.n);
  }
</script>

<svelte:window onkeydown={onkey} />

<div class="ratings" role="group" aria-label={label}>
  {#each GRADES as rating (rating.n)}
    <button type="button" class="choice" style:--chosen={`color-mix(in srgb, ${rating.color} 18%, transparent)`} disabled={busy} onclick={() => onrate(rating.n)}>{rating.label}{#if keys}<kbd>{rating.n}</kbd>{/if}</button>
  {/each}
</div>

<style>
  .ratings {
    display: flex;
    justify-content: center;
    gap: 4px;
    width: 100%;
  }
  button {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 8px;
    max-width: 132px;
    min-width: 0;
    height: 40px;
    overflow: hidden;
    border-radius: var(--r-control);
    background: none;
    font: 500 var(--fs-subheading) / 1 var(--font-ui);
  }
</style>
