<script lang="ts">
  import { onMount, tick } from "svelte";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import type { AnswerKind } from "./api";
  import { echo, readAnswer } from "./answer";
  import { loadMathfield } from "./mathlive";
  import MathText from "./MathText.svelte";

  /**
   * One answer box: numbers and fractions as plain text with a live
   * "3/7 ≈ 0.4286" echo, choices on keys 1–4, and algebra in a MathLive field whose
   * LaTeX goes to SymPy on the backend.
   */
  let {
    kind,
    choices = [],
    disabled = false,
    busy = false,
    label = "Your answer",
    onsubmit,
  }: {
    kind: AnswerKind;
    choices?: string[];
    disabled?: boolean;
    busy?: boolean;
    label?: string;
    onsubmit: (answer: string) => void;
  } = $props();
  const pane = useWorkspaceContext();

  let text = $state("");
  let picked = $state<number | null>(null);
  let flash = $state<"" | "ok" | "bad">("");
  let input = $state<HTMLInputElement>();
  let field = $state<HTMLElement & { value: string; focus(): void }>();
  let fieldReady = $state(false);
  let fieldError = $state("");
  const reading = $derived(readAnswer(text));

  /** Flashes the box green or red for a verdict; null (undecided) leaves it. */
  export async function mark(correct: boolean | null, choice?: number) {
    if (choice !== undefined) picked = choice;
    flash = "";
    await tick();
    if (correct !== null) requestAnimationFrame(() => (flash = correct ? "ok" : "bad"));
  }
  export function focus() {
    (kind === "expression" ? field : input)?.focus();
  }

  function submit(event?: Event) {
    event?.preventDefault();
    if (disabled || busy) return;
    const answer = kind === "expression" ? (field?.value ?? "").trim() : text.trim();
    if (answer) onsubmit(answer);
  }
  function choose(index: number) {
    if (disabled || busy || !choices[index]) return;
    picked = index;
    onsubmit(choices[index]);
  }
  function onkey(event: KeyboardEvent) {
    if (kind !== "choice" || !pane.active || event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.target as HTMLElement | null)?.closest("input,textarea,select,[contenteditable=true],math-field")) return;
    const index = Number(event.key) - 1;
    if (index >= 0 && index < Math.min(4, choices.length)) {
      event.preventDefault();
      choose(index);
    }
  }

  onMount(() => {
    if (kind !== "expression") return;
    loadMathfield()
      .then(() => (fieldReady = true))
      .catch(() => (fieldError = "The math field could not load; reload the page to try again."));
  });
</script>

<svelte:window onkeydown={onkey} />

{#if kind === "choice"}
  <div class="choices" role="group" aria-label="Choices">
    {#each choices as choice, index (index)}
      <button type="button" class="choice" class:ok={picked === index && flash === "ok"} class:bad={picked === index && flash === "bad"}
        aria-pressed={picked === index} disabled={disabled || busy} onclick={() => choose(index)}>
        {#if index < 4}<kbd>{index + 1}</kbd>{/if}<MathText text={choice} inline />
      </button>
    {/each}
  </div>
{:else if kind === "expression"}
  <!-- Enter is caught before MathLive so it checks instead of committing the field. -->
  <form class="answer" data-focus-box class:ok={flash === "ok"} class:bad={flash === "bad"} onsubmit={submit}
    onkeydowncapture={(event) => { if (event.key === "Enter" && (event.target as HTMLElement).tagName === "MATH-FIELD") submit(event); }}>
    {#if fieldReady}
      <math-field bind:this={field} class="field" aria-label={label} math-virtual-keyboard-policy="auto" read-only={disabled || undefined}
        oninput={() => (flash = "")}></math-field>
    {:else}<span class="field echo" role="status">{fieldError}</span>{/if}
    {#if !disabled}<button type="submit" class="button primary page-action" disabled={busy || !fieldReady}>Check</button>{/if}
  </form>
{:else}
  <form class="answer" data-focus-box class:ok={flash === "ok"} class:bad={flash === "bad"} onsubmit={submit}>
    <input bind:this={input} bind:value={text} aria-label={label} autocomplete="off" spellcheck="false" readonly={disabled}
      oninput={() => (flash = "")} placeholder={kind === "fraction" ? "3/7" : "0.25 or 1/4"} />
    <span class="echo" aria-live="polite" data-echo>{!text.trim() || reading?.kind === "integer" ? "" : reading ? echo(reading) : `can't read “${text.trim()}” yet`}</span>
    {#if !disabled}<button type="submit" class="button primary page-action" disabled={busy || !reading}>Check</button>{/if}
  </form>
{/if}

<style>
  .answer {
    display: flex;
    align-items: center;
    gap: 12px;
    width: min(100%, 520px);
    min-height: 54px;
    padding: 9px 9px 9px 16px;
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
    background: var(--sunk);
    transition: border-color var(--motion-ms, 140ms) ease;
  }
  .answer:focus-within {
    border-color: var(--muted);
  }
  .answer.ok {
    border-color: var(--success);
  }
  .answer.bad {
    border-color: var(--error);
  }
  /* The box around it is the field. */
  :global(:root body) .answer input {
    flex: 1;
    min-width: 0;
    height: 34px;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    font-size: calc(var(--fs-title) * 1.2);
  }
  .echo {
    overflow: hidden;
    color: var(--muted);
    font-size: var(--fs-control);
    font-variant-numeric: tabular-nums;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .field {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--ink);
    font-size: calc(var(--fs-title) * 1.2);
    text-align: left;
    --caret-color: var(--accent);
    --selection-background-color: color-mix(in srgb, var(--accent) 30%, transparent);
    --contains-highlight-background-color: color-mix(in srgb, var(--accent) 12%, transparent);
  }
  .choices {
    display: grid;
    gap: 8px;
    width: min(100%, 520px);
  }
  .choices button {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 48px;
    padding: 6px 14px;
    overflow: hidden;
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
    background: none;
    font-size: var(--fs-title);
    text-align: left;
  }
  .choices button:disabled {
    opacity: 1;
    cursor: default;
  }
  .choices .ok {
    border-color: var(--success);
    --chosen: color-mix(in srgb, var(--success) 18%, transparent);
  }
  .choices .bad {
    border-color: var(--error);
    --chosen: color-mix(in srgb, var(--error) 18%, transparent);
  }
</style>
