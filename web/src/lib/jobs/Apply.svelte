<script lang="ts">
  import { onMount } from "svelte";
  import { api, safeUrl, type Bootstrap, type Job, type JobDetail, type Resume } from "../api";
  import ConfirmDialog from "../ConfirmDialog.svelte";
  import EmptyState from "../EmptyState.svelte";
  import Loader from "../Loader.svelte";
  import { useFocus } from "../rika/focus.svelte";
  import UndoBar from "../UndoBar.svelte";
  import type { View } from "../workspace";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import ApplyCard from "./ApplyCard.svelte";
  import FillPlan from "./FillPlan.svelte";
  import { byDeadline, fillable, standing, type Asked, type Next, type Run } from "./apply";

  /** Jobs, second step: Rika fills in the forms of the jobs you chose; you check each one and send it. */
  let { workspace, onchange, onview }: { workspace: Bootstrap | null; onchange: () => Promise<void>; onview: (view: View) => void } = $props();
  const pane = useWorkspaceContext();
  const demo = $derived(workspace?.demo ?? true);
  const UNDO_MS = 8000;
  const PAGE = 100;
  /** `GET /api/learn/status` (kitty.web_learn): the stops a lesson can fix, and a lesson that runs now. */
  type Teaching = { stops: Record<string, { label: string }>; teacher: string; blocked: string | null; running: boolean; jobs: { job_id: number; state: string }[] };
  let jobs = $state<JobDetail[] | null>(null);
  let total = $state(0);
  let pages = $state(1);
  let resumes = $state<Resume[]>([]);
  let asked = $state<Asked[]>([]);
  let run = $state<Run | null>(null);
  let teaching = $state<Teaching | null>(null);
  let error = $state("");
  let open = $state<number | null>(null);
  /** Postings opened in your own browser, for the forms she cannot fill in. */
  let sites = $state<number[]>([]);
  /** Sent or removed a moment ago: it is saved when the time to undo is over. */
  let leaving = $state<{ job: JobDetail; to: "sent" | "removed" } | null>(null);
  let plan = $state<FillPlan>();
  let confirm = $state<ConfirmDialog>();
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  let seen = "";

  const usable = (job: JobDetail) => !!job.resume && (demo || resumes.some((resume) => resume.id === job.resume?.id && resume.available));
  const cards = $derived((jobs ?? []).filter((job) => job.id !== leaving?.job.id).map((job) =>
    ({ id: job.id, job, standing: standing({ ...job, resume: usable(job) ? job.resume : null }, run, asked, sites.includes(job.id) || !!run?.opened.includes(job.id)) })));
  const left = $derived(total - (leaving && jobs?.some((job) => job.id === leaving?.job.id) ? 1 : 0));
  const ready = $derived(fillable(cards));
  /** Watching the kept tabs is no work: whatever is pressed ends it. */
  const working = $derived(!!run?.running && run.phase !== "watching");
  const filling = $derived(!!run?.running && !["watching", "opening", "restarting"].includes(run.phase));
  const current = $derived(cards.find((card) => card.id === open));
  useFocus(() => current ? { kind: "job", id: current.id, title: `${current.job.title} at ${current.job.company}`, detail: current.standing.words } : null);

  async function load() {
    try {
      const [listed, library, questions, lessons] = await Promise.all([
        Promise.all(Array.from({ length: pages }, (_, at) => api<{ jobs: Job[]; total: number }>(`/jobs?view=queue&order=deadline&limit=${PAGE}&offset=${at * PAGE}`))),
        api<{ resumes: Resume[] }>("/resumes"),
        api<{ questions: Asked[] }>("/questions"),
        // Only a form that stopped where a lesson helps offers one; without it the page is whole.
        api<Teaching>("/learn/status").catch(() => null),
      ]);
      const ids = [...new Set(listed.flatMap((page) => page.jobs.map((job) => job.id)))];
      const details = await Promise.all(ids.map((id) => api<JobDetail>(`/jobs/${id}`)));
      if (gone) return;
      resumes = library.resumes;
      asked = questions.questions;
      teaching = lessons;
      jobs = byDeadline(details);
      total = listed[0].total;
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  async function watch() {
    clearTimeout(poll);
    if (gone || !pane.active) return;
    try {
      const next = await api<Run>("/automation/status");
      if (gone) return;
      const stamp = JSON.stringify([next.reports.map((report) => [report.job_id, report.status, report.note]), next.observed.length, next.running, next.opened, next.error]);
      if (seen && stamp !== seen) {
        // A form was finished, or a sent one was seen on the employer's page and is already in Track.
        await load();
        void onchange();
      }
      seen = stamp;
      run = next;
      // A lesson fills the form in again and may end anywhere.
      if (teaching?.running) await load();
      if (next.running || teaching?.running) poll = setTimeout(() => void watch(), 1800);
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  $effect(() => {
    if (pane.active) void watch();
    else clearTimeout(poll);
  });

  /** Saves the send or the removal that can no longer be undone. */
  async function settle(closing = false) {
    clearTimeout(leaveTimer);
    if (!leaving) return;
    const { job, to } = leaving;
    jobs = (jobs ?? []).filter((item) => item.id !== job.id);
    total -= 1;
    leaving = null;
    try {
      if (to === "sent") await api(`/jobs/${job.id}`, { action: "applied", value: true, when: "", note: "" }, { keepalive: closing });
      else await api("/jobs/bulk", { ids: [job.id], action: "state", value: "new" }, { keepalive: closing });
      await onchange();
    } catch (cause) {
      error = (cause as Error).message;
      await load();
    }
  }
  function leave(job: JobDetail, to: "sent" | "removed") {
    void settle();
    leaving = { job, to };
    if (open === job.id) open = null;
    leaveTimer = setTimeout(() => void settle(), UNDO_MS);
  }
  function undo() {
    clearTimeout(leaveTimer);
    leaving = null;
  }
  async function attempt(work: () => Promise<unknown>) {
    error = "";
    try {
      await work();
    } catch (cause) {
      error = (cause as Error).message;
    }
    void watch();
  }
  function site(job: JobDetail) {
    const url = safeUrl(job.url);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }
  function next(job: JobDetail, what: Next) {
    if (what === "fill" || what === "again") return void plan?.show([job.id]);
    if (what === "stop") return void attempt(() => api("/automation/stop", {}));
    if (what === "answer" || what === "resume") return void (open = job.id);
    if (what === "sent") return leave(job, "sent");
    if (what === "remove") return leave(job, "removed");
    if (what === "restart")
      return confirm?.ask({ title: "Restart Rika's Firefox?", text: "Every tab in it closes. Finish the forms waiting there first; nothing is sent.", confirm: "Restart",
        run: () => attempt(() => api("/automation/restart-firefox", { confirmed: true })) });
    void attempt(async () => {
      // A filled form is a tab in Rika's own Firefox, and her status says when it is in front; one she cannot fill opens here.
      if (what === "open") return api("/automation/show", { job_id: job.id });
      site(job);
      sites = [...sites, job.id];
    });
  }
  function teach(job: JobDetail) {
    confirm?.ask({ title: "Teach Rika this form?", text: `She fills it in again. Where she stops, ${teaching?.teacher ?? "the teacher"} changes rika!'s code.`, confirm: "Teach",
      run: () => attempt(async () => {
        await api("/learn/start", { job_ids: [job.id], confirmed: true });
        await load();
      }) });
  }
  onMount(() => {
    void load();
    const closing = () => void settle(true);
    window.addEventListener("pagehide", closing);
    return () => {
      gone = true;
      clearTimeout(poll);
      window.removeEventListener("pagehide", closing);
      void settle();
    };
  });
</script>

<div class="apply" data-fills-window>
  <div class="scroll">
    <div class="column">
      {#if error || run?.error}<p class="error-banner" role="alert">{error || run?.error}</p>{/if}
      {#if !jobs}{#if !error}<Loader label="Loading your jobs…" />{/if}
      {:else if !left}
        <EmptyState title="Nothing to apply to yet">{#snippet actions()}<button type="button" class="button" onclick={() => onview("jobs")}>Find jobs</button>{/snippet}</EmptyState>
      {:else}
        <header>
          <div>
            <h2 class="title">{left} to apply to</h2>
            <p>{filling ? `Filling in, ${Math.min((run?.reports.length ?? 0) + 1, run?.job_ids.length ?? 1)} of ${run?.job_ids.length}` : "Rika fills in the forms. You check them and press send."}</p>
          </div>
          {#if filling}<button type="button" class="button big" disabled={run?.phase === "stopping"} onclick={() => attempt(() => api("/automation/stop", {}))}>Stop</button>
          {:else if ready.length > 1}<button type="button" class="button big primary" onclick={() => plan?.show(ready)}>Fill in all</button>{/if}
        </header>
        <ul>
          {#each cards as { id, job, standing } (id)}
            {@const report = run?.reports.find((item) => item.job_id === id)}
            {@const learning = !!teaching?.running && teaching.jobs.some((item) => item.job_id === id && !["ready", "stopped"].includes(item.state))}
            <li>
              <ApplyCard {job} standing={learning ? { ...standing, words: "Rika is learning this form", next: null, ask: false } : standing} {resumes} {demo} open={open === id} busy={working && standing.next !== "stop"} filled={report?.filled ?? []}
                onopen={() => (open = open === id ? null : id)} onnext={(what) => next(job, what)} onremove={() => leave(job, "removed")} onchanged={load}
                onteach={teaching?.stops[id] && !teaching.blocked && !teaching.running ? () => teach(job) : undefined} {onview} />
            </li>
          {/each}
        </ul>
        {#if left > cards.length}<button type="button" class="button big more" onclick={() => {
          pages += 1;
          void load();
        }}>Show more</button>{/if}
      {/if}
    </div>
  </div>
  {#if leaving}<UndoBar onundo={undo}><strong>{leaving.job.title}</strong> {leaving.to === "sent" ? "is in Track" : "removed"}</UndoBar>{/if}
</div>
<FillPlan bind:this={plan} {demo} onstarted={(started) => {
  run = started;
  seen = "";
  void watch();
}} />
<ConfirmDialog bind:this={confirm} />

<style>
  .apply {
    position: relative;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
  }
  .scroll {
    overflow: auto;
    overscroll-behavior: contain;
  }
  .column {
    max-width: 900px;
    margin: 0 auto;
    padding: 34px 30px 80px;
  }
  .error-banner {
    margin: 0 0 18px;
  }
  header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 20px;
    margin-bottom: 22px;
  }
  .title {
    margin: 0;
    font: 680 26px / 1.2 var(--font-ui);
    letter-spacing: -0.018em;
  }
  header p {
    margin: 5px 0 0;
    color: var(--muted);
    font-size: 15px;
  }
  ul {
    display: grid;
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    min-width: 0;
  }
  .more {
    margin-top: 18px;
  }
  @media (max-width: 760px) {
    .column {
      padding: 18px 14px 80px;
    }
    header {
      align-items: center;
    }
    .title {
      font-size: 22px;
    }
  }
</style>
