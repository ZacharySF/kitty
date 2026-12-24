<script lang="ts">
  import AIReview from "../AIReview.svelte";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import type { Id } from "./api";
  import MathText from "./MathText.svelte";

  /**
   * Only after a wrong answer: you type your working, and once you approve the request and its cost the reply points at
   * the first wrong step, never the answer. The checker still does the marking.
   */
  let { problemId, demo = false }: { problemId: Id; demo?: boolean } = $props();
  const pane = useWorkspaceContext();
  const uid = $props.id();
  const id = `${pane.id}-math-explain-${uid}`;
  let working = $state("");
  const request = $derived({ path: "/math/explain", body: { problem_id: problemId, working } });
</script>

<section class="explain" aria-label="Explain my mistake">
  <label for={id}>Your working</label>
  <textarea {id} rows={4} maxlength={4000} bind:value={working} placeholder="One step per line"></textarea>
  <AIReview purpose="math-explain" text={working} preview={request} {demo} active={pane.active} previewLabel="Explain it">
    {#snippet draft(reply)}
      <div class="reply" role="note" aria-label="Explanation"><MathText text={reply} /></div>
    {/snippet}
  </AIReview>
</section>

<style>
  .explain {
    display: grid;
    gap: 8px;
    width: min(100%, 520px);
    padding-top: 18px;
    border-top: 1px solid var(--hairline);
    text-align: left;
  }
  label {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  textarea {
    width: 100%;
    font-size: var(--fs-subheading);
    resize: vertical;
  }
  .reply {
    font-size: var(--fs-heading);
    line-height: 1.55;
  }
</style>
