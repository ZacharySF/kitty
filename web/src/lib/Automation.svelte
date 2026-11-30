<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api, safeUrl } from "./api";
  import ApplyHealth from "./ApplyHealth.svelte";
  import Questions from "./Questions.svelte";
  import { useWorkspaceContext } from "./workspaceContext.svelte";
  const pane = useWorkspaceContext();

  let {
    jobIds = [],
    track = "",
    compact = false,
    demo = false,
    onchanged,
  }: {
    jobIds?: number[];
    track?: string;
    compact?: boolean;
    demo?: boolean;
    onchanged?: () => void;
  } = $props();
  type Report = {
    job_id: number;
    company: string;
    title: string;
    status: string;
    cause: "ready" | "human_boundary" | "missing_applicant_fact" | "unsupported_controls" | "unavailable" | "ineligible" | "browser_error";
    filled: string[];
    unanswered: string[];
    note: string | null;
    error: string | null;
    resumed: boolean;
    resume_label: string | null;
    recovery?: { action: string; result: string; reason: string; step: number }[];
  };
  type Status = {
    running: boolean;
    phase: string;
    job_ids: number[];
    reports: Report[];
    observed: { job_id: number; label: string }[];
    error: string | null;
    watched_count: number;
    activity?: { job_id: number; action: string } | null;
    last_activity_at?: string | null;
  };
  type Plan = {
    /** The proposed prepare_applications effect: Start approves exactly this digest, once. */
    effect: { id: string; digest: string; expires_at: string };
    mode: string;
    track: string | null;
    cap: number;
    job_ids: number[];
    jobs: {
      id: number;
      company: string;
      title: string;
      url: string;
      apply_url: string | null;
      ats: string;
      fill_state: string;
      blocker: string | null;
      retained_tab: boolean;
      resume: { label: string; available: boolean } | null;
      warnings: string[];
    }[];
    left: { job_id: number; company: string; title: string; reason: string }[];
    note: string;
    watch_hours: number;
    firefox_configured: boolean;
    known_answers: number;
    /** apply.yaml accept_application_terms: required terms-of-service/privacy boxes only. */
    accept_terms: boolean;
    authentication: {
      enabled: boolean;
      allow_account_creation: boolean;
      allow_account_terms: boolean;
      approved_origins: string[];
      configured_origins: string[];
      credentials_available: boolean;
      credential_problem: string | null;
      google_email: string | null;
      google_available: boolean;
      mode: "auto" | "configured" | "login" | "create" | "google";
      existing_account_origins: string[];
      manual_account_origins: string[];
      email_verification?: {
        enabled: boolean; scopes: {origin: string; sender_email: string}[];
        max_wait_seconds: number; max_age_seconds: number;
      };
    };
    recovery?: {
      enabled: boolean; max_actions: number; max_seconds: number; max_job_seconds: number;
      ai_available: boolean; model: string | null; provider: "openrouter" | "omp"; maximum_cost_usd: number;
      max_requests: number; problem: string | null; privacy_notice: string;
    };
  };
  let status = $state<Status | null>(null);
  let plan = $state<Plan | null>(null);
  let busy = $state(false);
  let error = $state("");
  let limit = $state(10);
  let watching = $state(true);
  let allowAuth = $state(false);
  let allowRecoveryAI = $state(false);
  let showQuestions = $state(false);
  let showOptions = $state(false);
  let showHealth = $state(false);
  /** The restart_firefox handoff whose confirmation is open (its job id). */
  let confirmingRestart = $state<number | null>(null);
  const labels: Record<string, string> = {
    idle: "Not running",
    starting: "Opening Firefox",
    filling: "Filling known answers",
    authenticating: "Accessing employer account",
    verifying: "Verifying employer email",
    recovering: "Fixer checking stalled form",
    watching: "Waiting for your submission confirmation",
    stopping: "Stopping safely",
    stopped: "Stopped",
    restarting: "Restarting the rika! Firefox",
    restarted: "Firefox restarted",
    completed: "Preparation finished",
    failed: "Needs attention",
    unattempted: "Not prepared yet",
    ready: "Ready at last check — review again",
    partial: "Needs your answers",
    blocked: "Needs your help",
    unsupported: "Fill this form yourself",
    error: "Could not prepare",
    skipped: "Not included",
    submitted: "Submission observed",
  };
  function label(value: string) {
    return labels[value] || value.replaceAll("_", " ");
  }
  let dialog: HTMLDialogElement;
  let cancel = $state<HTMLButtonElement>();
  let questionPanel = $state<{ focusQuestion: () => void }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let mounted = $state(false);
  let observedCount = 0;
  let previousRunning = false;
  let previousReports = "";

  async function refresh() {
    if (!pane.active) return;
    try {
      const next = await api<Status>("/automation/status");
      if (!mounted) return;
      status = next;
      const reportStamp = next.reports.map(report =>
        `${report.job_id}:${report.status}:${(report.note || "").startsWith("closed:")}`,
      ).join("|");
      if (
        next.observed.length !== observedCount ||
        (previousRunning && !next.running) || reportStamp !== previousReports
      ) {
        onchanged?.();
        void refreshLearning();
      }
      observedCount = next.observed.length;
      previousRunning = next.running;
      previousReports = reportStamp;
      clearTimeout(timer);
      if (next.running && pane.active)
        timer = setTimeout(() => {
          void refresh();
        }, 1800);
    } catch (cause) {
      if (mounted)
        error =
          cause instanceof Error
            ? cause.message
            : "Unable to load browser status";
    }
  }
  $effect(() => {
    if (!pane.active) {
      clearTimeout(timer);
      clearTimeout(learnTimer);
      allowAuth = false;
      allowRecoveryAI = false;
      plan = null;
      if (dialog?.open) dialog.close();
    } else if (mounted) {
      void refresh();
      void refreshLearning();
    }
  });
  async function inspect(
    mode: "selected" | "queue" | "queued" | "top" | "favorites",
    ids?: number[],
  ) {
    if (!pane.active || busy || dialog?.open) return;
    busy = true;
    error = "";
    allowAuth = false;
    allowRecoveryAI = false;
    try {
      const planInput = {
        mode,
        ...(track && !ids ? { track } : {}),
        limit,
        ...(mode === "selected" ? { job_ids: ids ?? jobIds } : {}),
      };
      plan = await api<Plan>("/automation/preflight", planInput);
      allowAuth = plan.authentication.approved_origins.length > 0 &&
        (plan.authentication.mode === "google"
          ? plan.authentication.google_available : plan.authentication.credentials_available);
      await tick();
      if (!pane.active) { plan = null; allowAuth = false; return; }
      dialog.showModal();
      cancel?.focus({ preventScroll: true });
      dialog.scrollTop = 0;
    } catch (cause) {
      error =
        cause instanceof Error ? cause.message : "Unable to prepare a plan";
    } finally {
      busy = false;
    }
  }
  async function start() {
    if (demo || busy || !plan?.job_ids.length) return;
    busy = true;
    error = "";
    try {
      status = await api<Status>("/automation/start", {
        effect_id: plan.effect.id,
        digest: plan.effect.digest,
        confirmed: true,
        watch: watching,
        authorize_authentication: allowAuth,
        authorize_recovery_ai: allowRecoveryAI,
      });
      dialog.close();
      onchanged?.();
      await refresh();
    } catch (cause) {
      error =
        cause instanceof Error
          ? cause.message
          : "Unable to start browser preparation";
    } finally {
      busy = false;
    }
  }
  async function stop() {
    busy = true;
    error = "";
    try {
      status = await api<Status>("/automation/stop", {});
      await refresh();
    } catch (cause) {
      error =
        cause instanceof Error
          ? cause.message
          : "Unable to stop browser worker";
    } finally {
      busy = false;
    }
  }
  /** A restart_firefox handoff's button: kitty kills its Firefox (what its lost
   * session still held is dropped, never sent) and starts it without old tabs. */
  async function restartFirefox() {
    busy = true;
    error = "";
    try {
      status = await api<Status>("/automation/restart-firefox", { confirmed: true });
      confirmingRestart = null;
      await refresh();
    } catch (cause) {
      error =
        cause instanceof Error
          ? cause.message
          : "Unable to restart Firefox";
    } finally {
      busy = false;
    }
  }
  function restartItem(report: Report) {
    return learning?.browser_mode !== "shared" && (report.note || "").startsWith("restart_firefox:");
  }
  type LearnJob = {
    job_id: number;
    company: string;
    title: string;
    state: string;
    line: string;
    reason: string | null;
    lessons: number;
  };
  type Learning = {
    running: boolean;
    phase: string;
    jobs: LearnJob[];
    questions: { id: string; job_id: number; question: string; why: string | null; options: string[] }[];
    /** Jobs whose latest fill stopped where a lesson can help (kitty.core.apply.learn.stops). */
    stops: Record<string, { cause: string; label: string }>;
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
  let confirmingTeach = $state<number[] | null>(null);
  let teachConfirm = $state<HTMLButtonElement>();
  let teachCancel = $state<HTMLButtonElement>();
  let teachOpener: HTMLElement | null = null;
  let answers = $state<Record<string, string>>({});
  let learnTimer: ReturnType<typeof setTimeout> | undefined;
  const learnLabels: Record<string, string> = {
    waiting: "Waiting",
    filling: "Filling again",
    teaching: "Teaching",
    finishing: "Finishing by hand",
    ready: "Ready for review",
    stopped: "Stopped",
  };
  const stopIds = $derived(
    Object.keys(learning?.stops ?? {}).map(Number).slice(0, 50),
  );
  function stopFor(id: number) {
    return learning?.stops[String(id)] ?? null;
  }
  async function refreshLearning() {
    if (!pane.active) return;
    try {
      const next = await api<Learning>("/learn/status");
      if (!mounted) return;
      if (learning?.running && !next.running) onchanged?.();
      learning = next;
      clearTimeout(learnTimer);
      if (next.running && pane.active)
        learnTimer = setTimeout(() => void refreshLearning(), 3000);
    } catch {
      /* Teaching is optional; preparation errors are reported by refresh(). */
    }
  }
  async function askTeach(ids: number[]) {
    teachOpener = document.activeElement as HTMLElement | null;
    confirmingTeach = ids;
    await tick();
    (teachConfirm?.disabled ? teachCancel : teachConfirm)?.focus();
  }
  function cancelTeach() {
    confirmingTeach = null;
    teachOpener?.focus();
  }
  async function teach() {
    if (demo || busy || !confirmingTeach) return;
    busy = true;
    error = "";
    try {
      learning = {
        ...(learning as Learning),
        ...(await api<Learning>("/learn/start", { job_ids: confirmingTeach, confirmed: true })),
      };
      confirmingTeach = null;
      await refreshLearning();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Unable to start teaching";
    } finally {
      busy = false;
    }
  }
  async function sendAnswer(id: string) {
    busy = true;
    error = "";
    try {
      await api("/learn/answer", { id, answer: answers[id] ?? "" });
      delete answers[id];
      await refreshLearning();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Unable to send the answer";
    } finally {
      busy = false;
    }
  }
  async function stopLearning() {
    busy = true;
    error = "";
    try {
      await api("/learn/stop", {});
      await refreshLearning();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Unable to stop teaching";
    } finally {
      busy = false;
    }
  }
  async function setAuto(enabled: boolean) {
    busy = true;
    error = "";
    try {
      await api("/learn/auto", { enabled });
      await refreshLearning();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Unable to save the learning setting";
      await refreshLearning();
    } finally {
      busy = false;
    }
  }
  function shortDate(at: string | null) {
    return at ? new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  }
  export async function reviewSelected() {
    await inspect("selected");
  }
  export function handleKey(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    if (
      !pane.active ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      target?.closest(
        "input:not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable]:not([contenteditable='false']), dialog",
      ) ||
      dialog?.open
    )
      return false;
    if (event.shiftKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      void inspect(jobIds.length ? "selected" : "favorites");
      return true;
    }
    if (event.key === "w") {
      event.preventDefault();
      void stop();
      return true;
    }
    if (event.key === "q") {
      event.preventDefault();
      showOptions = true;
      showQuestions = true;
      void tick().then(() => { if (pane.active) questionPanel?.focusQuestion(); });
      return true;
    }
    return false;
  }
  onMount(() => {
    mounted = true;
    void refreshLearning();
    return () => {
      mounted = false;
      clearTimeout(timer);
      clearTimeout(learnTimer);
    };
  });
</script>

<section
  class:panel={!compact}
  class="automation"
  class:compact
  aria-label="Application preparation"
>
  <header class="row">
    <div>
      <h3>
        {compact ? "Prepare this application" : "Review before preparing"}
      </h3>
      <p class="muted">
        First review the jobs and resumes. Then fill known answers in Firefox.
        Unknown answers stay blank; you review every form and submit yourself.
      </p>
    </div>
    <div class="row actions">
      {#if jobIds.length}<button
          class="button primary"
          onclick={() => inspect("selected")}
          disabled={busy}
          >{compact
            ? "Fill this job for review"
            : `Fill ${jobIds.length} selected for review`}</button
        >{:else}<p class="muted">
          Select jobs with the checkboxes, or choose a group below.
        </p>{/if}
      {#if compact && jobIds.length === 1 && stopFor(jobIds[0]) &&
        !status?.reports.some((report) => report.job_id === jobIds[0])}<button
          class="button"
          title={`Last stop: ${stopFor(jobIds[0])?.label}`}
          onclick={() => askTeach([jobIds[0]])}
          disabled={busy || learning?.running}>Teach kitty</button
        >{/if}
      {#if status?.running}<button
          class="button"
          onclick={stop}
          disabled={busy || status.phase === "stopping"}
          >Stop preparation / monitoring</button
        >{/if}
    </div>
  </header>
  <details bind:open={showOptions} class="preparation-options">
    <summary>More preparation options &amp; browser status</summary>
    {#if !compact}
      <p class="muted">
        Choose another group to review. These options use the category filter,
        not the other search filters.
      </p>
      <div class="row">
        <button class="button" onclick={() => inspect("queue")} disabled={busy}
          >Review recommended jobs (A &amp; B)</button
        >
        <button class="button" onclick={() => inspect("queued")} disabled={busy}
          >Review jobs added to queue</button
        >
        <button class="button" onclick={() => inspect("top")} disabled={busy}
          >Review all new &amp; queued jobs</button
        >
        <button
          class="button"
          onclick={() => inspect("favorites")}
          disabled={busy}>Review saved jobs</button
        >
      </div>
      <p class="muted">
        A means highest priority for review, B means worth considering, and C
        means lower priority or filtered out. A rank is not a guarantee of
        eligibility.
      </p>
    {/if}
    {#if !compact}<label class="limit"
        >Maximum jobs this time <input
          type="number"
          min="1"
          max="1000"
          step="1"
          bind:value={limit}
        />
        <span class="muted"
          >Also limited by your saved preparation settings{track
            ? ` · category: ${track}`
            : " · all categories"}.</span
        ></label
      >{/if}
    <button class="button" onclick={refresh} disabled={busy}
      >Refresh browser status</button
    >
    <button
      class="button"
      aria-expanded={showQuestions}
      onclick={() => (showQuestions = !showQuestions)}
      >{showQuestions ? "Hide" : "Show"} screening questions</button
    >
    {#if showQuestions}<Questions
        bind:this={questionPanel}
        jobId={compact && jobIds.length === 1 ? jobIds[0] : undefined}
        {demo}
      />{/if}
  </details>
  {#if !compact}
    <div class="health-toggle">
      <button
        type="button"
        class="text-button"
        aria-expanded={showHealth}
        aria-controls="apply-health"
        title="Ready rates per form provider, top causes and fill correctness"
        onclick={() => (showHealth = !showHealth)}>Health</button
      >
    </div>
    {#if showHealth}<ApplyHealth id="apply-health" />{/if}
  {/if}
  {#if status}
    <div aria-live="polite">
      <span class="badge">Browser: {label(status.phase)}</span
      >{#if status.running}<span class="muted">
          {status.watched_count} tabs watched</span
        >{/if}
    </div>
    {#if status.running && status.activity}<p class="muted" role="status">
        Job #{status.activity.job_id} · {status.activity.action.replaceAll("_", " ")}
      </p>{/if}
    {#if status.phase === "stopping"}<p class="muted">
        Stopping at the next safe boundary; an in-flight form operation may
        finish. Application tabs stay open.
      </p>{/if}
    {#if status.error}<p class="error-banner" role="alert">
        {status.error}
      </p>{/if}
    {#if status.reports.length}<details open>
        <summary>Latest preparation · {status.reports.length} jobs</summary>
        <ul class="reports">
          {#each status.reports as report (report.job_id)}<li>
              <strong
                >#{report.job_id} · {report.company} — {report.title}</strong
              > <span class="badge">{label(report.status)}</span>
              <p>
                {report.filled.length} fields filled{report.resumed
                  ? " · Reused your existing application tab"
                  : ""}{report.resume_label
                  ? ` · Resume: ${report.resume_label}`
                  : ""}
              </p>
              {#if report.filled.length}<p>
                  Completed: {report.filled.join("; ")}
                </p>{/if}
              {#if report.unanswered.length}<p>
                  Needs your answers: {report.unanswered.join("; ")}
                </p>{/if}
              {#if report.note || report.error}<p class="muted">
                  {report.error || report.note}
                </p>{/if}
              {#if report.recovery?.some(event => event.action !== "outcome")}
                <details>
                  <summary>Fixer activity</summary>
                  <ul>{#each report.recovery.filter(event => event.result !== "planned" && event.action !== "outcome") as event}
                    <li>{event.action} · {event.result.replaceAll("_", " ")} · {event.reason.replaceAll("_", " ")}</li>
                  {/each}</ul>
                </details>
              {/if}
              {#if restartItem(report)}
                {#if confirmingRestart === report.job_id}
                  <div class="restart-confirm" role="group" aria-label="Confirm Firefox restart">
                    <p>
                      Restart the rika! Firefox now? Finish or discard the tabs waiting
                      for you first: kitty closes every tab in that window and
                      reopens none. Nothing is submitted.
                    </p>
                    <button class="button" onclick={restartFirefox} disabled={busy || status.running}>
                      Restart now
                    </button>
                    <button class="button" onclick={() => (confirmingRestart = null)} disabled={busy}>
                      Cancel
                    </button>
                  </div>
                {:else}
                  <button class="button" onclick={() => (confirmingRestart = report.job_id)}
                    disabled={busy || status.running}>
                    Restart Firefox…
                  </button>
                {/if}
              {:else if ["partial", "blocked", "error"].includes(report.status) &&
                !/^(closed|listing):/.test(report.note || "")}
                {#if /^(login|consent|captcha|verification):/.test(report.note || "")}
                  <p>Complete that step in Firefox, then continue here. Existing answers are kept.</p>
                {/if}
                <button class="button" onclick={() => inspect("selected", [report.job_id])}
                  disabled={busy || (status.running && status.phase !== "watching")}>
                  Continue filling
                </button>
                {#if stopFor(report.job_id)}<button
                    class="button"
                    title={`Last stop: ${stopFor(report.job_id)?.label}`}
                    onclick={() => askTeach([report.job_id])}
                    disabled={busy || learning?.running}>Teach kitty</button
                  >{/if}
              {/if}
            </li>{/each}
        </ul>
      </details>{/if}
    {#each status.observed as item (item.job_id)}<p class="observed">
        Observed confirmation: {item.label}. Application and follow-ups
        recorded.
      </p>{/each}
  {/if}
  {#if learning && (!compact || confirmingTeach || learning.jobs.length || learning.error || learning.waiting.length)}
    <section class="learning" aria-labelledby="learning-title">
      <div class="row learning-head">
        <h4 id="learning-title">Learning</h4>
        <span class="muted">{learning.learned} {learning.learned === 1 ? "lesson" : "lessons"} learned</span>
        {#if !compact}<label class="auto" title="After a fill run, teach kitty about the stops a lesson can fix"
            ><input
              type="checkbox"
              checked={learning.auto}
              disabled={busy || demo}
              onchange={(event) => void setAuto(event.currentTarget.checked)}
            /> Learn automatically</label
          >{/if}
      </div>
      {#if learning.blocked}<p class="warning">Can't teach: {learning.blocked}</p>{/if}
      {#if learning.waiting.length}<div class="row">
          <p>
            {learning.waiting.length} {learning.waiting.length === 1 ? "stop waits" : "stops wait"} for preparation
            to stop.
          </p>
          <button class="button" onclick={stop} disabled={busy || status?.phase === "stopping"}
            >Stop watching and teach now</button
          >
        </div>{/if}
      {#if !compact && stopIds.length && !learning.running && !confirmingTeach}<button
          class="button"
          title="Jobs whose last fill stopped where a lesson can help"
          onclick={() => askTeach(stopIds)}
          disabled={busy}
          >Teach kitty on {stopIds.length} {stopIds.length === 1 ? "stop" : "stops"}</button
        >{/if}
      {#if confirmingTeach}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
          class="row"
          role="group"
          aria-label="Confirm teaching"
          onkeydown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              cancelTeach();
            }
          }}
        >
          <p>Fills again. If it stops, {learning?.teacher || "the teacher"} changes kitty's code.</p>
          <button bind:this={teachConfirm} class="button primary" onclick={teach} disabled={busy || demo}
            >Start teaching</button
          >
          <button bind:this={teachCancel} class="button" onclick={cancelTeach} disabled={busy}>Cancel</button>
        </div>
      {/if}
      {#if learning?.jobs.length}
        <ul class="reports" aria-live="polite">
          {#each learning.jobs as job (job.job_id)}<li>
              <strong>#{job.job_id} · {job.company} — {job.title}</strong>
              <span class="badge">{learnLabels[job.state] ?? job.state}</span>
              {#if job.reason || job.line}<p class="muted">{job.reason || job.line}</p>{/if}
              {#each learning.questions.filter((item) => item.job_id === job.job_id) as question (question.id)}
                <form
                  class="question"
                  onsubmit={(event) => {
                    event.preventDefault();
                    void sendAnswer(question.id);
                  }}
                >
                  <label for={`answer-${question.id}`}>{question.question}</label>
                  <div class="row answer">
                    <input
                      id={`answer-${question.id}`}
                      class="grow"
                      type="text"
                      maxlength="2000"
                      autocomplete="off"
                      title={[question.why, question.options.length ? `Choices: ${question.options.join(", ")}` : ""]
                        .filter(Boolean).join(". ")}
                      bind:value={answers[question.id]}
                    />
                    <button class="button primary" disabled={busy}>Send answer</button>
                  </div>
                </form>
              {/each}
            </li>{/each}
        </ul>
      {/if}
      {#if learning?.running}<button
          class="button"
          onclick={stopLearning}
          disabled={busy || learning.phase === "stopping"}>Stop teaching</button
        >{/if}
      {#if learning?.error}<p class="error-banner" role="alert">{learning.error}</p>{/if}
      {#if !compact}
        <details class="history" open={learning.history.length > 0 && learning.history.length <= 5}>
          <summary>What kitty learned</summary>
          {#if !learning.history.length}<p class="muted">No lessons yet. Kitty learns when a fill stops.</p>{/if}
          <ul class="reports">
            {#each learning.history as run (`${run.job_id}:${run.at}`)}<li>
                <strong>#{run.job_id} · {run.company || "Removed job"} — {run.title}</strong>
                <span class="badge"
                  >{run.lessons.some((lesson) => lesson.learned)
                    ? "Learned"
                    : run.finished
                      ? "Ready for review"
                      : "Stopped"}</span
                >
                <span class="muted">{shortDate(run.at)}</span>
                {#each run.lessons.filter((lesson) => lesson.summary) as lesson, index (index)}<p
                    class:muted={!lesson.learned}
                  >
                    {lesson.summary}
                  </p>{/each}
                {#if !run.lessons.length && run.reason}<p class="muted">{run.reason}</p>{/if}
              </li>{/each}
          </ul>
        </details>
      {/if}
    </section>
  {/if}
  <p class="muted safety">
    You review consent, security checks and final submission. Leaving this
    screen does not stop preparation.
  </p>
  {#if demo}<p class="muted">
      Demo: you can review sample plans, but Firefox preparation is disabled.
    </p>{/if}
  {#if status?.running}<p class="muted" role="status">
      {label(status.phase)}. Keep Firefox open to review your applications.
    </p>{/if}
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
</section>

<dialog bind:this={dialog} aria-label="Review preparation plan">
  <h3>Review your autofill plan</h3>
  {#if plan}
    <p>
      {plan.jobs.length}
      {plan.jobs.length === 1 ? "job" : "jobs"} included · maximum {plan.cap} this
      time · {plan.known_answers}
      saved answers
    </p>
    <p>
      Check the jobs and resumes below. rika! fills your saved details and
      leaves unknown answers blank.
    </p>
    {#if demo}<p class="muted">
        This is a demo: you can review the plan, but no employer pages will
        open.
      </p>
    {:else if !plan.firefox_configured}<p class="error-banner">
        Firefox is not configured. Install Firefox or set its location in your
        configuration before starting.
      </p>{/if}
    <ul class="reports">
      {#each plan.jobs as job (job.id)}<li>
          <strong>#{job.id} · {job.company} — {job.title}</strong>
          {#if safeUrl(job.apply_url || job.url)}<p>
              <a
                href={safeUrl(job.apply_url || job.url)}
                target="_blank"
                rel="noopener noreferrer"
                >Review destination: {job.apply_url || job.url}</a
              >
            </p>{/if}
          <p>
            {job.retained_tab
              ? "Will try your existing application tab"
              : "Will open a new application tab"} · {label(job.fill_state)}
          </p>
          <p>
            Resume: {job.resume?.label || "None chosen"}{job.resume &&
            !job.resume.available
              ? " — unavailable or changed"
              : ""}
          </p>
          {#if job.blocker}<p class="muted">
              Previous blocker: {job.blocker}
            </p>{/if}{#each job.warnings as warning}<p class="warning">
              {warning}
            </p>{/each}
          <details>
            <summary>Application website details</summary>
            <p>Form provider: {job.ats}</p>
          </details>
        </li>{/each}
    </ul>
    {#if plan.left.length}<details>
        <summary>Jobs not included · {plan.left.length}</summary>
        <ul>
          {#each plan.left as job}<li>
              #{job.job_id}
              {job.company}: {job.reason}
            </li>{/each}
        </ul>
      </details>{/if}
    <details>
      <summary>How this plan is protected</summary>
      <p class="muted">{plan.note}</p>
    </details>
    <label class="check"
      ><input
        type="checkbox"
        bind:checked={watching}
        disabled={plan.watch_hours <= 0}
      />
      Record my application when a supported confirmation page appears after I submit.
      Watch for up to {plan.watch_hours} hours.</label
    >
    {#if plan.accept_terms}<p class="muted">
        Kitty ticks required terms-of-service and privacy boxes for you.
      </p>{/if}
    <div class="auth">
      <h4>Account access</h4>
      {#if plan.authentication.mode === "google"}
        <p>Reuse the signed-in Google account <strong>{plan.authentication.google_email}</strong>. Google passwords and permission screens stay manual.</p>
      {:else}
        <p>rika! detects sign-in or account creation and uses your saved email and password. No account-type selection is needed.</p>
        {#if plan.authentication.credential_problem}<p class="warning">{plan.authentication.credential_problem}</p>{/if}
      {/if}
      <details>
        <summary>Approved account destinations</summary>
        <ul>{#each plan.authentication.approved_origins as origin}<li><code>{origin}</code></li>{:else}<li>No eligible HTTPS destination.</li>{/each}</ul>
        {#if plan.authentication.manual_account_origins?.length}
          <p class="muted">These accounts stay manual; existing signed-in sessions can be reused:</p>
          <ul>{#each plan.authentication.manual_account_origins as origin}<li><code>{origin}</code></li>{/each}</ul>
        {/if}
        {#if plan.authentication.email_verification?.enabled}
          <p class="muted">Scoped Gmail verification:</p>
          <ul>{#each plan.authentication.email_verification.scopes as scope}
            <li><code>{scope.origin}</code> · <code>{scope.sender_email}</code></li>
          {/each}</ul>
        {/if}
      </details>
      <label class="check">
        <input type="checkbox" bind:checked={allowAuth} disabled={busy ||
          !(plan.authentication.mode === "google" ? plan.authentication.google_available : plan.authentication.credentials_available) ||
          !plan.authentication.approved_origins.length} />
        {plan.authentication.mode === "google" ? "Use the reviewed signed-in Google account" : "Sign in or create required employer accounts with my saved credentials"}
      </label>
      <p class="muted">Only reviewed HTTPS destinations receive credentials.
        {#if plan.authentication.allow_account_terms || plan.authentication.allow_account_creation}
          Required routine account terms are included.
        {/if}
        {#if plan.authentication.email_verification?.enabled}
          Fresh matching employer emails may be read in your signed-in Gmail session. Codes and mail are not sent to AI.
          Other consent, CAPTCHA, non-email security checks and final submission stay manual.
        {:else}
          Other consent, CAPTCHA, MFA, email verification and final submission stay manual.
        {/if}
      </p>
    </div>
    {#if plan.recovery}
      <div class="auth">
        <h4>Stall recovery</h4>
        <p class="muted">{plan.recovery.enabled
          ? `Local fixer · up to ${plan.recovery.max_actions} actions / ${plan.recovery.max_seconds}s. No credentials or submissions are replayed.`
          : "Automatic recovery is disabled."}</p>
        <label class="check">
          <input type="checkbox" bind:checked={allowRecoveryAI} disabled={busy || !plan.recovery.ai_available} />
          Allow model-assisted recovery{plan.recovery.model ? ` · ${plan.recovery.model}` : ""}
          · {plan.recovery.provider === "omp"
            ? `up to ${plan.recovery.max_requests} requests through omp's sign-in for this entire batch`
            : `$${plan.recovery.maximum_cost_usd.toFixed(2)} maximum for this entire batch`}
        </label>
        {#if plan.recovery.problem}<p class="muted">{plan.recovery.problem}</p>{/if}
        <details><summary>Recovery permissions</summary>
          <p class="muted">{plan.recovery.privacy_notice}</p>
          <p class="muted">Inspect fresh field state, wait for loading, restore the owned tab’s focus, recommit an exact saved invalid value, retry supported blank fields, or reload a proven pristine page. Ineffective strategies are not repeated on unchanged evidence. Unknown facts and security checks are handed back to you.</p>
        </details>
      </div>
    {/if}
    <p>
      Continuing opens these employer pages and may upload the resumes listed
      above. Review every filled form in Firefox, then press Submit yourself.
      Changes to this plan require another review.
    </p>
    <div class="row">
      <button bind:this={cancel} class="button" onclick={() => dialog.close()}
        >Cancel</button
      ><button
        class="button primary"
        onclick={start}
        disabled={demo ||
          busy ||
          (status?.running && status.phase !== "watching") ||
          !plan.job_ids.length ||
          !plan.firefox_configured}>Prepare in Firefox — I submit myself</button
      >
    </div>
  {/if}
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
</dialog>

<style>
  .automation {
    padding: 1rem;
  }
  .compact {
    padding: 0.5rem 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: center;
  }
  .actions {
    margin-left: auto;
  }
  h3 {
    margin: 0 0 0.4rem;
  }
  p {
    line-height: 1.5;
  }
  .preparation-options {
    margin-top: 1rem;
    border-top: 1px solid var(--border);
    padding-top: 0.8rem;
  }
  .health-toggle {
    margin-top: 0.8rem;
    border-top: 1px solid var(--border);
    padding-top: 0.4rem;
  }
  summary {
    cursor: pointer;
    color: var(--ink);
    padding: 0.4rem 0;
  }
  a {
    color: var(--accent);
    overflow-wrap: anywhere;
  }
  .limit {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    flex-wrap: wrap;
    margin: 0.7rem 0;
  }
  input[type="number"] {
    width: 5rem;
    padding: 0.4rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--ink);
    border-radius: 0.4rem;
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
  .safety {
    font-size: 0.85rem;
  }
  .check {
    display: flex;
    gap: 0.5rem;
    align-items: start;
    margin: 1rem 0;
  }
  .auth {
    border: 1px solid var(--warning);
    padding: 0.7rem;
    border-radius: 0.5rem;
  }
  .auth code {
    overflow-wrap: anywhere;
  }
  .observed {
    color: var(--success);
  }
  .learning {
    margin: 1rem 0 0.8rem;
    border-top: 1px solid var(--hairline);
    padding-top: 0.8rem;
  }
  .learning h4 {
    margin: 0;
  }
  .learning-head .auto {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin-left: auto;
  }
  .history {
    margin-top: 0.6rem;
  }
  .learning > .row {
    margin-bottom: 0.6rem;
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
  dialog {
    color: var(--ink);
    background: var(--surface-raised);
    border: 1px solid var(--border);
    border-radius: 0.8rem;
    max-width: 46rem;
    max-height: 85vh;
    width: calc(100% - 3rem);
    overflow: auto;
  }
  dialog::backdrop {
    background: color-mix(in srgb, var(--canvas) 80%, transparent);
  }
  @media (max-width: 600px) {
    .actions {
      margin-left: 0;
    }
    .automation {
      padding: 0.7rem;
    }
  }
</style>
