<script lang="ts">
  import AIReview from "./AIReview.svelte";
  import { mindMapFeedbackRequest, type MindMapFeedbackGraph } from "./mindMapFeedback";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /** A question to the AI about the open map: what is sent is shown and approved before anything leaves. */
  let { title, graph, demo = false }: { title: string; graph: MindMapFeedbackGraph; demo?: boolean } = $props();
  const pane = useWorkspaceContext();
  let question = $state("Does this map make sense?");
  const request = $derived(mindMapFeedbackRequest(title, question, graph));
  const text = $derived(JSON.stringify(request, null, 2));
</script>

<section class="fields" aria-label="Ask about this map">
  <label class="field">Question<textarea rows={3} maxlength={4000} bind:value={question}></textarea></label>
  <p class="muted">Names, notes and links go to OpenRouter.</p>
  <AIReview purpose="mind-map-feedback" {text} {demo} mindMap={request} active={pane.active} previewLabel="Review what is sent" />
</section>

<style>
  p {
    margin: 0;
  }
  textarea {
    resize: vertical;
  }
</style>
