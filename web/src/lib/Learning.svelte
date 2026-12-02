<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api } from "./api";
  import { useWorkspaceContext } from "./workspaceContext.svelte";
  const pane = useWorkspaceContext();

  /**
   * What kitty learned and is learning (kitty.web_learn). `page`: Career → Learning, always
   * shown, every stop listed with its own Teach. `drawer`: inside Prepare applications.
   * `job`: a job's Application tab, shown only while there is something to act on.
   */
  let {
    mode = "page",
    demo = false,
    onstatus,
    onchanged,
  }: {
    mode?: "page" | "drawer" | "job";
    demo?: boolean;
    onstatus?: (status: Learning) => void;
    onchanged?: () => void;
  } = $props();

  type LearnJob = {
    job_id: number;
    company: string;
    title: string;
    state: string;
    line: string;
    reason: string | null;
    lessons: number;
  };
  export type Learning = {
    running: boolean;
    phase: string;
    jobs: LearnJob[];
    questions: { id: string; job_id: number; question: string; why: string | null; options: string[] }[];
    /** Jobs whose latest fill stopped where a lesson can help (kitty.core.apply.learn.stops). */
    stops: Record<string, { cause: string; label: string; company: string; title: string }>;
    auto: boolean;
    browser_mode: string;
    teacher: string;
    /** learn.auto on kitty's Firefox: stops queued until preparation (and its watching) ends. */
    waiting: number[];
    /** Why teaching cannot start right now (no teacher command, uncommitted code), or null. */
    blocked: string | null;
    /** Lessons whose code reached the checkout, across every run. */
    learned: number;
    history: {
      job_id: number;
      company: string;
      title: string;
      at: string | null;
      finished: boolean;
      reason: string;
      lessons: { verdict: string; summary: string; learned: boolean }[];
    }[];
    error: string | null;
  };
  let learning = $state<Learning | null>(null);
  let busy = $state(false);
  let error = $state("");
  let mounted = false;
  let confirming = $state<number[] | null>(null);
  let confirmButton = $state<HTMLButtonElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let opener: HTMLElement | null = null;
  let answers = $state<Record<string, string>>({});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const labels: Record<string, string> = {
    waiting: "Waiting",
    filling: "Filling again",
    teaching: "Teaching",
    finishing: "Finishing by hand",
    ready: "Ready for review",
    stopped: "Stopped",
  };
  const stopIds = $derived(Object.keys(learning?.stops ?? {}).map(Number).slice(0, 50));
  const shown = $derived(
    !!learning && (mode !== "job" || !!(confirming || learning.jobs.length || learning.error || learning.waiting.length)),
  );

  export async function refresh() {
    if (!pane.active) return;
    try {
      const next = await api<Learning>("/learn/status");
      if (!mounted) return;
      if (learning?.running && !next.running) onchanged?.();
      learning = next;
      onstatus?.(next);
      clearTimeout(timer);
      if ((next.running || next.waiting.length) && pane.active) timer = setTimeout(() => void refresh(), 3000);
    } catch (cause) {
      if (mode === "page") error = cause instanceof Error ? cause.message : "Unable to load learning";
    }
  }
  /** Ask before teaching on these stops (the confirmation names the teacher). */
  export async function askTeach(ids: number[]) {
    opener = document.activeElement as HTMLElement | null;
    confirming = ids;
    await tick();
    (confirmButton?.disabled ? cancelButton : confirmButton)?.focus();
  }
  function cancel() {
    confirming = null;
    opener?.focus();
  }
  async function act(path: string, body: Record<string, unknown>, failure: string) {
    busy = true;
    error = "";
    try {
      await api(path, body);
      return true;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : failure;
      return false;
    } finally {
      busy = false;
      await refresh();
    }
  }
  async function teach() {
    if (demo || busy || !confirming) return;
    if (await act("/learn/start", { job_ids: confirming, confirmed: true }, "Unable to start teaching")) confirming = null;
  }
  async function sendAnswer(id: string) {
    if (await act("/learn/answer", { id, answer: answers[id] ?? "" }, "Unable to send the answer")) delete answers[id];
  }
  function shortDate(at: string | null) {
    return at ? new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  }
  $effect(() => {
    if (!pane.active) clearTimeout(timer);
    else if (mounted) void refresh();
  });
  onMount(() => {
    mounted = true;
    void refresh();
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  });
</script>

{#if shown && learning}
  <section class="learning" class:page={mode === "page"} class:panel={mode === "page"} aria-labelledby={`learning-title-${mode}`}>
    <div class="row head">
      {#if mode === "page"}<h2 id={`learning-title-${mode}`}>Learning</h2>{:else}<h4 id={`learning-title-${mode}`}>Learning</h4>{/if}
      <span class="muted">{learning.learned} {learning.learned === 1 ? "lesson" : "lessons"} learned</span>
      {#if mode !== "job"}<label class="auto" title="After a fill run, teach kitty about the stops a lesson can fix"
          ><input
            type="checkbox"
            checked={learning.auto}
            disabled={busy || demo}
            onchange={(event) => void act("/learn/auto", { enabled: event.currentTarget.checked }, "Unable to save the learning setting")}
          /> Learn automatically</label
        >{/if}
    </div>
    {#if learning.blocked}<p class="warning">Can't teach: {learning.blocked}</p>{/if}
    {#if learning.waiting.length}<div class="row">
        <p>{learning.waiting.length} {learning.waiting.length === 1 ? "stop waits" : "stops wait"} for preparation to stop.</p>
        <button class="button" onclick={() => void act("/automation/stop", {}, "Unable to stop preparation")} disabled={busy}
          >Stop watching and teach now</button
        >
      </div>{/if}

    {#if mode === "page"}
      <h3>Stops kitty can learn from</h3>
      {#if !stopIds.length}<p class="muted">None right now. Fill jobs in Prepare applications; stops land here.</p>
      {:else}
        <ul class="reports">
          {#each stopIds as id (id)}<li class="row">
              <span class="grow"
                ><strong>#{id} · {learning.stops[id].company} — {learning.stops[id].title}</strong>
                <span class="muted">{learning.stops[id].label}</span></span
              >
              <button class="button" onclick={() => askTeach([id])} disabled={busy || learning.running}>Teach kitty</button>
            </li>{/each}
        </ul>
      {/if}
    {/if}
    {#if mode !== "job" && stopIds.length > (mode === "page" ? 1 : 0) && !learning.running && !confirming}<button
        class="button"
        title="Jobs whose last fill stopped where a lesson can help"
        onclick={() => askTeach(stopIds)}
        disabled={busy}>Teach kitty on {stopIds.length} {stopIds.length === 1 ? "stop" : "stops"}</button
      >{/if}

    {#if confirming}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="row"
        role="group"
        aria-label="Confirm teaching"
        onkeydown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            cancel();
          }
        }}
      >
        <p>Fills again. If it stops, {learning.teacher} changes kitty's code.</p>
        <button bind:this={confirmButton} class="button primary" onclick={teach} disabled={busy || demo}>Start teaching</button>
        <button bind:this={cancelButton} class="button" onclick={cancel} disabled={busy}>Cancel</button>
      </div>
    {/if}

    {#if learning.jobs.length}
      {#if mode === "page"}<h3>Teaching now</h3>{/if}
      <ul class="reports" aria-live="polite">
        {#each learning.jobs as job (job.job_id)}<li>
            <strong>#{job.job_id} · {job.company} — {job.title}</strong>
            <span class="badge">{labels[job.state] ?? job.state}</span>
            {#if job.reason || job.line}<p class="muted">{job.reason || job.line}</p>{/if}
            {#each learning.questions.filter((item) => item.job_id === job.job_id) as question (question.id)}
              <form
                class="question"
                onsubmit={(event) => {
                  event.preventDefault();
                  void sendAnswer(question.id);
                }}
              >
                <label for={`answer-${mode}-${question.id}`}>{question.question}</label>
                <div class="row answer">
                  <input
                    id={`answer-${mode}-${question.id}`}
                    type="text"
                    maxlength="2000"
                    autocomplete="off"
                    title={[question.why, question.options.length ? `Choices: ${question.options.join(", ")}` : ""]
                      .filter(Boolean)
                      .join(". ")}
                    bind:value={answers[question.id]}
                  />
                  <button class="button primary" disabled={busy}>Send answer</button>
                </div>
              </form>
            {/each}
          </li>{/each}
      </ul>
    {/if}
    {#if learning.running}<button
        class="button"
        onclick={() => void act("/learn/stop", {}, "Unable to stop teaching")}
        disabled={busy || learning.phase === "stopping"}>Stop teaching</button
      >{/if}
    {#if learning.error}<p class="error-banner" role="alert">{learning.error}</p>{/if}
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}

    {#if mode !== "job"}
      <details class="history" open={mode === "page" || (learning.history.length > 0 && learning.history.length <= 5)}>
        <summary>What kitty learned</summary>
        {#if !learning.history.length}<p class="muted">No lessons yet. Kitty learns when a fill stops.</p>{/if}
        <ul class="reports">
          {#each learning.history as run (`${run.job_id}:${run.at}`)}<li>
              <strong>#{run.job_id} · {run.company || "Removed job"} — {run.title}</strong>
              <span class="badge"
                >{run.lessons.some((lesson) => lesson.learned) ? "Learned" : run.finished ? "Ready for review" : "Stopped"}</span
              >
              <span class="muted">{shortDate(run.at)}</span>
              {#each run.lessons.filter((lesson) => lesson.summary) as lesson, index (index)}<p class:muted={!lesson.learned}>
                  {lesson.summary}
                </p>{/each}
              {#if !run.lessons.length && run.reason}<p class="muted">{run.reason}</p>{/if}
            </li>{/each}
        </ul>
      </details>
    {/if}
  </section>
{/if}

<style>
  .learning:not(.page) {
    margin: 1rem 0 0.8rem;
    border-top: 1px solid var(--hairline);
    padding-top: 0.8rem;
  }
  .page {
    padding: 1rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: center;
  }
  .grow {
    flex: 1 1 14rem;
    min-width: 0;
  }
  h2,
  h4 {
    margin: 0;
  }
  h3 {
    margin: 1rem 0 0.2rem;
    padding-top: 0.8rem;
    border-top: 1px solid var(--hairline);
  }
  .head .auto {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin-left: auto;
  }
  .learning > .row:not(.head) {
    margin: 0.6rem 0;
  }
  .reports {
    padding-left: 1.2rem;
  }
  .reports li {
    padding: 0.6rem 0;
    border-bottom: 1px solid var(--border);
  }
  .reports p {
    margin: 0.3rem 0;
  }
  p {
    line-height: 1.5;
  }
  .history {
    margin-top: 0.8rem;
  }
  summary {
    cursor: pointer;
    padding: 0.4rem 0;
  }
  .question {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.35rem;
    margin: 0.5rem 0;
  }
  .answer input {
    flex: 1 1 12rem;
    min-width: 0;
    padding: 0.4rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--ink);
    border-radius: 0.4rem;
  }
  .warning {
    color: var(--warning);
  }
</style>
