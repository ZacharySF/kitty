<script lang="ts">
  import type { Snippet } from "svelte";
  import { api, type TaskRecord } from "./api";
  import type { MindMapFeedbackRequest } from "./mindMapFeedback";

  /**
   * One question to an AI, asked in two presses: the first shows who gets it, the most it can cost and exactly what is
   * sent (the server prepares that request and answers only it); Send approves and sends it. The answer is a draft:
   * `onresult` takes it, or it is shown here (by `draft`, if given).
   */
  let { purpose, text, demo = false, onresult, mindMap, preview: request, draft, active = true, previewLabel = "Ask AI" }: {
    purpose: string;
    text: string;
    demo?: boolean;
    onresult?: (text: string) => void;
    mindMap?: MindMapFeedbackRequest;
    /** A feature's own preview route that builds the reviewed text server-side (e.g. `/math/explain`). */
    preview?: { path: string; body: Record<string, unknown> };
    draft?: Snippet<[string]>;
    active?: boolean;
    previewLabel?: string;
  } = $props();

  /** The prepared request; `effect` is its proposed `ai_request` effect, run by digest. With omp there is no price: its own sign-in pays. */
  type Review = {
    provider: "openrouter" | "omp";
    model: string;
    text: string;
    system_prompt: string;
    maximum_cost_usd: number;
    privacy_notice: string;
    effect: { id: string; digest: string };
  };
  let review = $state<Review | null>(null);
  let busy = $state(false);
  let error = $state("");
  let output = $state("");
  let reviewed = $state("");
  let answered = $state("");
  const asked = $derived(JSON.stringify(request ?? mindMap ?? { purpose, text }));
  const ready = $derived(active && !demo && !busy && Boolean(text.trim()) && (!mindMap || Boolean(mindMap.question.trim() && mindMap.graph.nodes.length)));
  /** Whole cents, never under the most the request can cost. */
  const budget = $derived(review ? Math.max(0.01, Math.ceil(review.maximum_cost_usd * 100) / 100) : 0);

  async function attempt(work: () => Promise<void>) {
    busy = true;
    error = "";
    try { await work(); } catch (cause) { error = (cause as Error).message; } finally { busy = false; }
  }
  const prepare = () => attempt(async () => {
    const now = asked;
    review = await api<Review>(request?.path ?? (mindMap ? "/ai/mind-map/preview" : "/ai/preview"), request?.body ?? mindMap ?? { purpose, text });
    reviewed = now;
  });
  const send = () => attempt(async () => {
    if (!review) return;
    const now = reviewed;
    output = "";
    let { task } = await api<{ task: TaskRecord }>("/ai/run", { effect_id: review.effect.id, digest: review.effect.digest, confirmed: true, budget_usd: budget });
    while (task.status === "running") {
      await new Promise((done) => setTimeout(done, 600));
      task = await api<TaskRecord>(`/tasks/${task.id}`);
    }
    review = null;
    if (task.status === "failed") throw new Error(task.error || "The AI did not answer");
    const answer = (task.result as { text: string }).text;
    if (onresult) return onresult(answer);
    output = answer;
    answered = now;
  });
  function copy() {
    navigator.clipboard.writeText(output).catch(() => (error = "The clipboard is not available. Select the text to copy it."));
  }
</script>

<div class="ai-review">
  {#if review && reviewed === asked}
    <div class="slab ask" role="group" aria-label="Send to AI">
      <p><b>{review.model}</b><span>{review.provider === "omp" ? "through omp" : `at most $${budget.toFixed(2)}`}</span></p>
      <details>
        <summary>What is sent</summary>
        <p>{review.privacy_notice}</p>
        <pre>{review.text}</pre>
        <pre>{review.system_prompt}</pre>
      </details>
      <div class="acts">
        <button type="button" class="button" disabled={busy} onclick={() => (review = null)}>Cancel</button>
        <button type="button" class="button primary" disabled={!active || busy} onclick={send}>{busy ? "Asking…" : "Send"}</button>
      </div>
    </div>
  {:else}<button type="button" class="button" disabled={!ready} title={demo ? "Off in the demo" : undefined} onclick={prepare}>{previewLabel}</button>{/if}
  {#if error}<p class="failed" role="alert">{error}</p>{/if}
  {#if output}
    <section aria-label="AI draft" aria-live="polite">
      {#if answered !== asked}<p class="old" role="status">This answers an earlier question.</p>{/if}
      {#if draft}{@render draft(output)}{:else}<pre class="answer">{output}</pre>{/if}
      <button type="button" class="text-button" onclick={copy}>Copy</button>
    </section>
  {/if}
</div>

<style>
  .ai-review {
    display: grid;
    gap: 10px;
    justify-items: start;
    min-width: 0;
  }
  .ask,
  section {
    display: grid;
    gap: 10px;
    justify-self: stretch;
    min-width: 0;
  }
  .ask {
    padding: 12px 14px;
  }
  p {
    margin: 0;
  }
  .ask > p {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 2px 12px;
  }
  .ask span,
  .old,
  details p {
    color: var(--muted);
  }
  pre {
    max-height: 280px;
    margin: 8px 0 0;
    overflow: auto;
    color: var(--muted);
    font: 400 var(--fs-label) / 1.55 var(--font-ui);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .answer {
    max-height: none;
    margin: 0;
    color: var(--ink);
    font-size: inherit;
    line-height: 1.6;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .failed {
    color: var(--error);
  }
  section > .text-button {
    justify-self: start;
  }
</style>
