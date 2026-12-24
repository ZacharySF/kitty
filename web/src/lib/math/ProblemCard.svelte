<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api } from "../api";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import type { Problem, Verdict } from "./api";
  import AnswerInput from "./AnswerInput.svelte";
  import ExplainMistake from "./ExplainMistake.svelte";
  import Feedback, { type FeedbackLine } from "./Feedback.svelte";
  import MathText from "./MathText.svelte";

  /**
   * One generated problem in the middle of the page, checked by the engine. The first decided answer is the graded one
   * (the server counts it); it can be tried again until it is right or shown. A wrong answer offers an explanation.
   */
  let {
    topicId,
    title,
    demo = false,
    nextLabel = "Next",
    ongraded,
    onnext,
  }: {
    topicId: string;
    /** The topic it practises. */
    title: string;
    demo?: boolean;
    nextLabel?: string;
    ongraded?: (correct: boolean, verdict: Verdict) => void;
    onnext?: () => void;
  } = $props();
  const pane = useWorkspaceContext();

  let problem = $state<Problem | null>(null);
  let error = $state("");
  let busy = $state(false);
  let lines = $state<FeedbackLine[]>([]);
  let graded = $state<boolean | null>(null);
  let explaining = $state(false);
  let box = $state<{ mark: (correct: boolean | null, choice?: number) => Promise<void>; focus: () => void }>();
  let shown = 0;
  const finished = $derived(lines.some((line) => line.verdict.correct === true || line.verdict.revealed));

  onMount(async () => {
    try {
      problem = await api<Problem>("/math/problems", { topic_id: topicId });
      shown = performance.now();
      await tick();
      box?.focus();
    } catch (cause) {
      error = (cause as Error).message;
    }
  });

  async function submit(answer: string) {
    if (!problem || busy || finished) return;
    busy = true;
    error = "";
    try {
      const verdict = await api<Verdict>("/math/answers", { problem_id: problem.problem_id, answer, elapsed_ms: Math.round(performance.now() - shown) });
      lines = [{ verdict, answer, kind: problem.answer_kind }, ...lines].slice(0, 3);
      const choice = problem.answer_kind === "choice" ? problem.choices?.indexOf(answer) : undefined;
      void box?.mark(verdict.correct, choice);
      if (graded === null && verdict.correct !== null) {
        graded = verdict.correct;
        ongraded?.(verdict.correct, verdict);
      }
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  function onkey(event: KeyboardEvent) {
    if (!finished || !onnext || !pane.active || event.key !== "Enter" || event.defaultPrevented) return;
    if ((event.target as HTMLElement | null)?.closest("textarea,button,[role=dialog]")) return;
    event.preventDefault();
    onnext();
  }
</script>

<svelte:window onkeydown={onkey} />

<div class="problem" data-problem={problem ? String(problem.problem_id) : undefined}>
  <p class="topic">{title}</p>
  {#if problem}
    <div class="prompt"><MathText text={problem.prompt_md} /></div>
    <AnswerInput bind:this={box} kind={problem.answer_kind} choices={problem.choices} disabled={finished} {busy} onsubmit={submit} />
    {#if finished && onnext}<button type="button" class="button primary page-action" onclick={onnext}>{nextLabel}</button>{/if}
    {#if lines.length}<Feedback {lines} />{/if}
    {#if graded === false && !explaining}<button type="button" class="text-button" onclick={() => (explaining = true)}>Explain my mistake</button>{/if}
    {#if explaining}<ExplainMistake problemId={problem.problem_id} {demo} />{/if}
  {/if}
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
</div>

<style>
  .problem {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    gap: 20px;
    width: min(100%, 640px);
    text-align: center;
  }
  p {
    margin: 0;
  }
  .topic {
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .prompt {
    margin-bottom: 8px;
    font-size: calc(var(--fs-title) * 1.35);
    line-height: 1.5;
    text-wrap: pretty;
  }
</style>
