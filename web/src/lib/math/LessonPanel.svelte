<script lang="ts">
  import { onMount, tick } from "svelte";
  import Icon from "../Icon.svelte";
  import { api } from "../api";
  import { BLANK, type Lesson, type TextbookList, type Verdict } from "./api";
  import { echo, readAnswer } from "./answer";
  import MathText from "./MathText.svelte";
  import ProblemCard from "./ProblemCard.svelte";
  import { dueIn } from "./review";
  import { asMath } from "./tex";
  import TextbookCard from "./TextbookCard.svelte";

  /**
   * A topic's lesson: a worked example, the same kind of problem with later steps left for you, then problems on your own.
   * It ends early after a run of misses. Only the solo answers count towards mastery. The topic's Grinstead & Snell
   * exercises stand below the example.
   */
  let {
    topicId,
    demo = false,
    titles,
    onchange,
    ondone,
  }: {
    topicId: string;
    demo?: boolean;
    /** Topic titles by id, for a textbook exercise's linked topics. */
    titles: Record<string, string>;
    /** A graded answer may have moved the topic's mastery. */
    onchange: () => void;
    ondone: () => void;
  } = $props();

  const STAGES = ["Example", "Guided", "Solo"] as const;
  type Stage = (typeof STAGES)[number] | "Done";
  let lesson = $state<Lesson | null>(null);
  let error = $state("");
  let stage = $state<Stage>("Example");
  let reached = $state(0);

  // Guided: one instance, a step at a time.
  let step = $state(0);
  let blank = $state("");
  let miss = $state(false);
  let note = $state("");
  let revealed = $state("");
  let checking = $state(false);
  let blankInput = $state<HTMLInputElement>();
  let shown = 0;

  // Solo.
  let solo = $state(0);
  let results = $state<(boolean | null)[]>([]);
  let streak = $state(0);
  let endedEarly = $state(false);
  let mastery = $state<Verdict["mastery"] | null>(null);

  // Textbook: the topic's exercises, the first few until asked; one is worked in place of the sheet.
  const FEW = 6;
  let textbook = $state<TextbookList | null>(null);
  let textbookError = $state("");
  let working = $state("");
  let allExercises = $state(false);
  const exercises = $derived(allExercises ? (textbook?.exercises ?? []) : (textbook?.exercises ?? []).slice(0, FEW));

  const stageIndex = $derived(stage === "Done" ? 3 : STAGES.indexOf(stage));
  const guided = $derived(lesson?.guided[step]);
  const typed = $derived(readAnswer(blank));
  const stopping = $derived(!!lesson && streak >= lesson.stop_after_misses);
  const right = $derived(results.filter((result) => result === true).length);

  onMount(async () => {
    void loadTextbook();
    try {
      lesson = await api<Lesson>(`/math/lessons/${encodeURIComponent(topicId)}`);
      results = Array(lesson.solo_count).fill(null);
    } catch (cause) {
      error = (cause as Error).message;
    }
  });

  async function loadTextbook() {
    try {
      textbook = await api<TextbookList>(`/math/textbook?${new URLSearchParams({ topic_id: topicId })}`);
      textbookError = "";
    } catch (cause) {
      textbookError = (cause as Error).message;
    }
  }

  async function go(next: Stage) {
    stage = next === "Guided" && !lesson?.guided.length ? "Solo" : next;
    if (stage !== "Done") reached = Math.max(reached, STAGES.indexOf(stage));
    if (stage === "Guided") {
      shown = performance.now();
      await tick();
      blankInput?.focus();
    }
  }

  async function checkBlank(event?: Event) {
    event?.preventDefault();
    if (!guided || checking || !blank.trim() || revealed) return;
    checking = true;
    try {
      const verdict = await api<Verdict>("/math/answers", { problem_id: guided.problem_id, answer: blank.trim(), elapsed_ms: Math.round(performance.now() - shown) });
      if (verdict.correct) {
        note = "Right.";
        await nextStep();
      } else if (verdict.correct === null) {
        note = verdict.feedback || "Couldn't read that: try a number or a fraction like 3/7.";
      } else {
        miss = true;
        note = verdict.feedback || "Not quite: work the step again.";
        if (verdict.revealed && verdict.canonical) revealed = asMath(verdict.canonical);
      }
    } catch (cause) {
      note = (cause as Error).message;
    } finally {
      checking = false;
    }
  }

  async function nextStep() {
    blank = "";
    miss = false;
    revealed = "";
    if (lesson && step < lesson.guided.length - 1) {
      step += 1;
      shown = performance.now();
      await tick();
      blankInput?.focus();
    } else step = lesson?.guided.length ?? 0;
  }

  function graded(correct: boolean, verdict: Verdict) {
    results[solo] = correct;
    streak = correct ? 0 : streak + 1;
    if (verdict.mastery) mastery = verdict.mastery;
    onchange();
  }

  function nextSolo() {
    if (!lesson) return;
    if (stopping) {
      endedEarly = true;
      stage = "Done";
    } else if (solo < lesson.solo_count - 1) solo += 1;
    else stage = "Done";
  }

  function restart() {
    step = 0;
    solo = 0;
    streak = 0;
    endedEarly = false;
    note = "";
    results = Array(lesson?.solo_count ?? 0).fill(null);
    void go("Example");
  }
</script>

<section class="lesson" aria-label="Lesson">
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if lesson && working}
    <button type="button" class="text-button" onclick={() => (working = "")}>Back to the lesson</button>
    {#key working}<TextbookCard exerciseId={working} {titles} ongraded={() => void loadTextbook()} />{/key}
  {:else if lesson}
    <header>
      <h2>{lesson.title}</h2>
      <ol aria-label="Lesson stages">
        {#each STAGES as name, index (name)}
          <li><button type="button" class="choice" class:on={name === stage} aria-current={name === stage ? "step" : undefined} disabled={index > reached || stage === "Done"} onclick={() => go(name)}
            >{#if index < stageIndex}<Icon name="check" size={13} />{/if}{name}</button></li>
        {/each}
      </ol>
    </header>

    {#if stage === "Example"}
      <div class="question"><MathText text={lesson.example.prompt_md} /></div>
      <ol class="steps">{#each lesson.example.steps as line, index (index)}<li><MathText text={line} inline /></li>{/each}</ol>
      <div class="foot"><button type="button" class="button primary page-action" onclick={() => go("Guided")}>Try one</button></div>
    {:else if stage === "Guided"}
      {#if guided}
        <div class="question"><MathText text={guided.prompt_md} /></div>
        <ol class="steps">
          {#each guided.steps.slice(0, guided.blank_step) as line, index (index)}<li><MathText text={line} inline /></li>{/each}
          {#if guided.steps[guided.blank_step] !== undefined}
            {@const [before, after = ""] = guided.steps[guided.blank_step].split(BLANK)}
            <li class="active" data-blank>
              <MathText text={before} inline />
              {#if revealed}<b><MathText text={revealed} inline /></b>
              {:else}<form onsubmit={checkBlank}><input bind:this={blankInput} class:miss bind:value={blank} aria-label="Fill the blank" autocomplete="off" oninput={() => { miss = false; }} /></form>{/if}
              <MathText text={after} inline />
            </li>
          {/if}
        </ol>
        <div class="foot">
          {#if revealed}<button type="button" class="button primary page-action" onclick={nextStep}>Continue</button>
          {:else}<button type="button" class="button primary page-action" disabled={checking || !blank.trim()} onclick={checkBlank}>Check</button>{/if}
          <span class:bad={miss} aria-live="polite">{note}{#if typed && typed.kind !== "integer"}<small>{echo(typed)}</small>{/if}</span>
        </div>
      {:else}
        <p>Every step is right.</p>
        <div class="foot"><button type="button" class="button primary page-action" onclick={() => go("Solo")}>Go solo</button></div>
      {/if}
    {:else if stage === "Solo"}
      <div class="run">
        <span class="marks" role="img" aria-label={`Problem ${solo + 1} of ${lesson.solo_count}, ${right} right`}>
          {#each results as result, index (index)}<i class:cur={index === solo} class:right={result === true} class:wrong={result === false}></i>{/each}
        </span>
        {#if streak > 1 || stopping}<span class="bad">{streak} of {lesson.stop_after_misses} misses</span>{/if}
      </div>
      <div class="solo">
        {#key solo}
          <ProblemCard {topicId} {demo} title={`Problem ${solo + 1} of ${lesson.solo_count}`} nextLabel={stopping ? "End the lesson" : solo < lesson.solo_count - 1 ? "Next" : "Finish"} ongraded={graded} onnext={nextSolo} />
        {/key}
      </div>
    {:else}
      <div class="done">
        <h2 data-lesson-result>{right} of {results.filter((result) => result !== null).length} right</h2>
        <p data-mastery={mastery?.state}>{endedEarly ? "Take a break and try again." : mastery?.state === "mastered" ? "Mastered" : mastery ? `${Math.round((mastery.progress ?? 0) * 100)}% learned` : ""}</p>
        <div class="foot">
          <button type="button" class="button" onclick={restart}>Start again</button>
          <button type="button" class="button primary" onclick={ondone}>Next</button>
        </div>
      </div>
    {/if}

    {#if (stage === "Example" || stage === "Done") && (textbook?.exercises.length || textbookError)}
      <section class="book" aria-label="Textbook">
        <h3>Exercises</h3>
        {#if textbookError}<p>{textbookError}</p>{/if}
        {#if textbook}
          <ul>
            {#each exercises as exercise (exercise.id)}
              <li data-exercise={exercise.id}>
                <button type="button" onclick={() => (working = exercise.id)}>
                  <b>{exercise.label}</b><span>{exercise.section_title}{exercise.program ? ", a program" : ""}</span>
                  {#if exercise.card}<small class:due={exercise.card.due}>{exercise.card.due ? "Due" : dueIn(exercise.card.due_at, Date.now())}</small>{/if}
                </button>
              </li>
            {/each}
          </ul>
          {#if textbook.exercises.length > FEW}<button type="button" class="text-button" onclick={() => (allExercises = !allExercises)}>{allExercises ? "Show fewer" : `Show all ${textbook.exercises.length}`}</button>{/if}
          <p class="credit">{textbook.source.title}, {textbook.source.version}, {textbook.source.licence}</p>
        {/if}
      </section>
    {/if}
  {/if}
</section>

<style>
  .lesson {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 24px;
    width: min(100%, 720px);
  }
  .lesson > .text-button {
    justify-self: start;
  }
  .lesson > :global(.textbook) {
    justify-self: center;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px 20px;
  }
  h2 {
    margin: 0;
    font-size: calc(var(--fs-title) * 1.35);
  }
  h3,
  p {
    margin: 0;
  }
  ol,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  header ol {
    display: flex;
    gap: 2px;
  }
  header button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 11px;
    border-radius: var(--r-control);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  header button.on {
    color: var(--ink);
  }
  .question {
    font-size: calc(var(--fs-title) * 1.1);
    line-height: 1.6;
  }
  .steps li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    min-height: 56px;
    padding: 10px 0;
    border-top: 1px solid var(--hairline);
    font-size: var(--fs-title);
  }
  .steps li:last-child {
    border-bottom: 1px solid var(--hairline);
  }
  .steps b {
    color: var(--success);
  }
  .steps form {
    display: contents;
  }
  :global(:root body) .steps input {
    width: 110px;
    height: 36px;
    border-color: var(--accent);
    font-size: var(--fs-title);
    text-align: center;
  }
  :global(:root body) .steps input.miss {
    border-color: var(--error);
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 14px;
    color: var(--muted);
    font-size: var(--fs-subheading);
  }
  .foot small {
    margin-left: 10px;
    color: var(--subtle);
    font-size: var(--fs-control);
  }
  p {
    color: var(--muted);
    font-size: var(--fs-subheading);
  }
  .bad {
    color: var(--error);
  }
  .run {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 20px;
    font-size: var(--fs-label);
  }
  .marks {
    display: flex;
    gap: 6px;
  }
  .marks i {
    width: 28px;
    height: 6px;
    border: 1px solid var(--hairline);
    border-radius: min(2px, var(--r-panel));
  }
  .marks .cur {
    border-color: var(--ink);
  }
  .marks .right {
    border-color: transparent;
    background: var(--success);
  }
  .marks .wrong {
    border-color: transparent;
    background: var(--error);
  }
  .solo {
    display: grid;
    justify-items: center;
    padding: 40px 0;
  }
  .done {
    display: grid;
    justify-items: center;
    gap: 10px;
    padding: 48px 0;
  }
  .done h2 {
    font-size: calc(var(--fs-title) * 2);
  }
  .done .foot {
    margin-top: 16px;
  }
  .book {
    display: grid;
    gap: 10px;
    margin-top: 24px;
  }
  .book > .text-button {
    justify-self: start;
  }
  .book li {
    border-top: 1px solid var(--hairline);
  }
  .book li button {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 44px;
    padding: 0 8px;
    background: none;
    font-size: var(--fs-subheading);
    text-align: left;
  }
  .book li button:hover {
    background: var(--wash);
  }
  .book b {
    min-width: 52px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .book li span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .book small {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .book small.due {
    color: var(--warning);
  }
  .credit {
    color: var(--subtle);
    font-size: var(--fs-chrome);
  }
</style>
