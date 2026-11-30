<script lang="ts">
  import type { Snippet } from "svelte";
  import { api, type TaskRecord } from "./api";
  import type { MindMapFeedbackRequest } from "./mindMapFeedback";
  import { useWorkspaceContext } from "./workspaceContext.svelte";
  const pane = useWorkspaceContext();
  const instanceId = $props.id();
  const controlId = `${pane.id}-ai-review-${instanceId}`;
  let {
    purpose,
    text,
    demo = false,
    onresult,
    mindMap,
    preview: request,
    draft,
    active = true,
    previewLabel = "Review AI request",
  }: {
    purpose: string;
    text: string;
    demo?: boolean;
    onresult?: (text: string) => void;
    mindMap?: MindMapFeedbackRequest;
    /** A feature's own preview route that builds the reviewed text server-side (e.g. `/math/explain`). */
    preview?: { path: string; body: Record<string, unknown> };
    /** Renders the returned draft instead of the plain text block. */
    draft?: Snippet<[string]>;
    active?: boolean;
    previewLabel?: string;
  } = $props();
  /** The reviewed plan; `effect` is its proposed `ai_request` effect, run by digest.
   * `provider` follows Rika's brain: an omp request is billed by omp's sign-in (maximum $0). */
  type Review = {
    purpose: string;
    provider: "openrouter" | "omp";
    model: string;
    text: string;
    system_prompt: string;
    max_output_tokens: number;
    maximum_cost_usd: number;
    privacy_notice: string;
    effect: { id: string; digest: string; expires_at: string };
  };
  let review = $state<Review | null>(null);
  let busy = $state(false);
  let approved = $state(false);
  let budget = $state(0.05);
  let error = $state("");
  let output = $state("");
  let cost = $state<number | null>(null);
  let billedByOmp = $state(false);
  let reviewedRequest = $state("");
  let outputRequest = $state("");
  const requestKey = $derived(JSON.stringify(request ?? mindMap ?? { purpose, text }));
  const stale = $derived(reviewedRequest !== requestKey);
  $effect(() => {
    if (!active) approved = false;
  });
  async function preview() {
    if (!active || busy || demo || (mindMap && (!mindMap.question.trim() || !mindMap.graph.nodes.length))) return;
    const selectedRequest = requestKey;
    const body = request
      ? request.body
      : mindMap
        ? JSON.parse(selectedRequest) as MindMapFeedbackRequest
        : { purpose, text };
    busy = true;
    error = "";
    approved = false;
    review = null;
    try {
      review = await api<Review>(
        request ? request.path : mindMap ? "/ai/mind-map/preview" : "/ai/preview",
        body,
      );
      reviewedRequest = selectedRequest;
      budget = Math.max(0.01, Math.ceil(review.maximum_cost_usd * 100) / 100);
    } catch (e) {
      error = String(e instanceof Error ? e.message : e);
    } finally {
      busy = false;
    }
  }
  async function run() {
    if (!active || demo || !review || stale || !approved || busy) return;
    busy = true;
    const sentRequest = requestKey;
    error = "";
    output = "";
    try {
      const started = await api<{ task: TaskRecord }>("/ai/run", {
        effect_id: review.effect.id,
        digest: review.effect.digest,
        confirmed: true,
        budget_usd: budget,
      });
      let task = started.task;
      while (task.status === "running") {
        await new Promise((r) => setTimeout(r, 600));
        task = await api<TaskRecord>(`/tasks/${task.id}`);
      }
      review = null;
      approved = false;
      if (task.status === "failed")
        throw new Error(task.error || "AI request failed");
      const result = task.result as { text: string; cost_usd: number | null; provider: string };
      output = result.text;
      outputRequest = sentRequest;
      cost = result.cost_usd;
      billedByOmp = result.provider === "omp";
    } catch (e) {
      error = String(e instanceof Error ? e.message : e);
    } finally {
      busy = false;
    }
  }
</script>

<section class="ai-review" aria-label="Reviewed AI assistance">
  <p class="muted">
    Only this text is sent. Treat the answer as a draft; nothing is changed for you.
  </p>
  <button
    class="button"
    onclick={preview}
    disabled={!active || busy || !text.trim() || demo ||
      (mindMap && (!mindMap.question.trim() || !mindMap.graph.nodes.length))}
    >{busy ? "Working…" : previewLabel}</button
  >
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if review}
    <div class="review-box">
      <strong>{review.model}</strong>
      <p>
        {review.provider === "omp"
          ? "Billed by omp's sign-in, outside the daily limit"
          : `Maximum token cost: $${review.maximum_cost_usd.toFixed(6)}`} · {review.max_output_tokens}
        output tokens
      </p>
      <p class="muted">{review.privacy_notice}</p>
      <details>
        <summary>Exact text and instructions sent</summary>
        <h4>Selected text</h4>
        <pre>{review.text}</pre>
        <h4>Instructions</h4>
        <pre>{review.system_prompt}</pre>
      </details>
      {#if review.provider !== "omp"}<label for={`${controlId}-budget`}
        >Request spending limit (USD)<input
          id={`${controlId}-budget`}
          type="number"
          bind:value={budget}
          min={0}
          max={100}
          step="0.01"
        /></label
      >{/if}
      <label class="approval" for={`${controlId}-approval`}
        ><input id={`${controlId}-approval`} type="checkbox" bind:checked={approved} /> I approve sending this
        text{review.provider === "omp" ? " through omp" : " and the bounded paid request"}.</label
      >
      {#if stale}<p role="alert">Selection changed. Review again.</p>{/if}
      <button
        class="button primary"
        onclick={run}
        disabled={!active || busy ||
          stale ||
          !approved ||
          budget < review.maximum_cost_usd}>Send approved request</button
      >
    </div>
  {/if}
  {#if output}<div class="review-box">
      <h3>AI draft — check before using</h3>
      {#if outputRequest !== requestKey}
        <p role="status">This draft belongs to an earlier selection or question, not the current one. Review and send again for new feedback.</p>
      {/if}
      {#if draft}{@render draft(output)}{:else}<pre class="draft">{output}</pre>{/if}
      <small
        >{billedByOmp
          ? "Billed by omp's sign-in"
          : `Reported cost: ${cost === null ? "not provided; maximum remains reserved" : `$${cost.toFixed(6)}`}`}</small
      >{#if onresult}<button class="button" disabled={!active} onclick={() => onresult?.(output)}
          >Use this draft for review</button
        >{/if}<button
        class="button"
        onclick={() =>
          navigator.clipboard.writeText(output).catch(() => {
            error = "Clipboard unavailable; select the draft to copy.";
          })}>Copy draft</button
      >
    </div>{/if}
</section>

<style>
  .ai-review {
    display: grid;
    gap: 0.7rem;
  }
  .review-box {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 1rem;
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 28rem;
    overflow: auto;
    font: inherit;
  }
  label {
    display: grid;
    gap: 0.3rem;
  }
  .approval {
    display: flex;
    align-items: flex-start;
    gap: 0.7rem;
  }
  .approval input {
    width: auto;
  }
  .draft {
    line-height: 1.65;
  }
</style>
