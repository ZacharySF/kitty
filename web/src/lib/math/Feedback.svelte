<script lang="ts" module>
  import type { AnswerKind, Verdict } from "./api";

  export type FeedbackLine = { verdict: Verdict; answer: string; kind: AnswerKind };
  type Tone = "equal" | "mistake" | "different" | "undecided";

  /** The line's tone: the checker's kind, or one read from `correct` for exact answers. */
  export function toneOf(verdict: Verdict): Tone {
    return verdict.kind ?? (verdict.correct === null ? "undecided" : verdict.correct ? "equal" : "different");
  }
  const TITLE: Record<Tone, string> = {
    equal: "Correct",
    mistake: "A common mistake",
    different: "Not quite",
    undecided: "Couldn't decide",
  };
</script>

<script lang="ts">
  import MathText from "./MathText.svelte";
  import { asMath } from "./tex";

  /** What the checker said of each answer, newest first; older ones fade. */
  let { lines }: { lines: FeedbackLine[] } = $props();
</script>

<div class="feed" aria-live="polite">
  {#each lines as line, index (lines.length - index)}
    {@const tone = toneOf(line.verdict)}
    <div class="line {tone}" class:old={index > 0} data-tone={tone}>
      <p><b>{TITLE[tone]}</b> <span class="wrote"><MathText inline text={line.kind === "expression" ? `$${line.answer}$` : line.answer.replace(/\$/g, "\\$")} /></span></p>
      {#if line.verdict.feedback}<p><MathText inline text={line.verdict.feedback} /></p>
      {:else if tone === "undecided"}<p>Nothing was marked. Write it another way.</p>{/if}
      {#if line.verdict.canonical && (line.verdict.correct || line.verdict.revealed)}<p class="answer">{line.verdict.correct ? "Exactly" : "The answer is"} <MathText inline text={asMath(line.verdict.canonical)} /></p>{/if}
    </div>
  {/each}
</div>

<style>
  .feed {
    display: grid;
    width: min(100%, 520px);
  }
  .line {
    --tone: var(--error);
    display: grid;
    gap: 4px;
    padding: 12px 0;
    text-align: left;
  }
  .line + .line {
    border-top: 1px solid var(--hairline);
  }
  .line.equal {
    --tone: var(--success);
  }
  .line.undecided {
    --tone: var(--warning);
  }
  .line.old {
    opacity: 0.55;
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-subheading);
  }
  b {
    color: var(--tone);
    font-weight: 600;
  }
  .wrote {
    margin-left: 6px;
  }
  .answer {
    color: var(--ink);
  }
</style>
