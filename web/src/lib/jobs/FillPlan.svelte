<script lang="ts">
  import { api } from "../api";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import type { Run } from "./apply";

  /** What Rika will open and type, before she starts. Start approves exactly this plan, once; sending stays yours. */
  let { demo = false, onstarted }: { demo?: boolean; onstarted: (run: Run) => void } = $props();
  type Plan = {
    /** The proposed prepare_applications effect: Start approves this digest. */
    effect: { id: string; digest: string };
    job_ids: number[];
    jobs: { id: number; company: string; title: string; resume: { label: string } | null }[];
    left: { job_id: number; company: string; title: string; reason: string }[];
    watch_hours: number;
    firefox_configured: boolean;
    known_answers: number;
    authentication: { approved_origins: string[]; credentials_available: boolean; google_email: string | null; google_available: boolean; mode: string };
    recovery?: { ai_available: boolean; provider: string; maximum_cost_usd: number; privacy_notice: string };
  };
  const pane = useWorkspaceContext();
  const uid = $props.id();
  let dialog: HTMLDialogElement;
  let cancel = $state<HTMLButtonElement>();
  let plan = $state<Plan | null>(null);
  let signIn = $state(false);
  let help = $state(false);
  let busy = $state(false);
  let error = $state("");
  const login = $derived(!!plan?.authentication.approved_origins.length
    && (plan.authentication.mode === "google" ? plan.authentication.google_available : plan.authentication.credentials_available));
  const resumes = $derived([...new Set((plan?.jobs ?? []).map((job) => job.resume?.label).filter(Boolean))]);

  /** Jobs over the most she fills in one run; the rest of what is left out has a reason of its own. */
  const left = $derived((plan?.left ?? []).filter((job) => !job.reason.startsWith("over this run's cap")));
  const later = $derived((plan?.left.length ?? 0) - left.length);

  export async function show(ids: number[]) {
    if (!pane.active || dialog.open) return;
    plan = null;
    error = "";
    help = false;
    dialog.showModal();
    try {
      plan = await api<Plan>("/automation/preflight", { mode: "selected", job_ids: ids, limit: Math.min(ids.length, 1000) });
      signIn = login;
    } catch (cause) {
      error = (cause as Error).message;
    }
    cancel?.focus();
  }
  async function start() {
    if (demo || busy || !plan?.job_ids.length) return;
    busy = true;
    error = "";
    try {
      onstarted(await api<Run>("/automation/start", {
        effect_id: plan.effect.id, digest: plan.effect.digest, confirmed: true, watch: plan.watch_hours > 0, authorize_authentication: signIn, authorize_recovery_ai: help,
      }));
      dialog.close();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  $effect(() => {
    if (!pane.active) dialog.close();
  });
</script>

<dialog bind:this={dialog} aria-labelledby={`${uid}-title`}>
  <h2 id={`${uid}-title`}>{!plan ? "Fill in" : plan.jobs.length === 1 ? `Fill in ${plan.jobs[0].company}` : `Fill in ${plan.jobs.length} forms`}</h2>
  {#if plan}
    {#if plan.jobs.length > 1}<ul>{#each plan.jobs as job (job.id)}<li>{job.title}<span>{job.company}</span></li>{/each}</ul>{/if}
    {#if plan.jobs.length}<p>Rika opens {plan.jobs.length === 1 ? "the form" : "each form"} in her Firefox and types your details{plan.known_answers ? `, your ${plan.known_answers} saved ${plan.known_answers === 1 ? "answer" : "answers"}` : ""}{resumes.length ? ` and adds your resume (${resumes.join(", ")})` : ""}. She stops before the end: only you press send.</p>{/if}
    {#if later}<p>{later === 1 ? "The other one waits" : `The other ${later} wait`}: she does {plan.jobs.length} at a time.</p>{/if}
    {#if left.length}<p>Not {left.map((job) => `${job.company} (${job.reason})`).join(", ")}</p>{/if}
    {#if login}<label title={plan.authentication.approved_origins.join("\n")}><input type="checkbox" bind:checked={signIn} />{plan.authentication.mode === "google" ? `Sign in with Google (${plan.authentication.google_email})` : "Sign in or make an account with my saved login"}</label>{/if}
    {#if plan.recovery?.ai_available}<label title={plan.recovery.privacy_notice}><input type="checkbox" bind:checked={help} />Let AI help if a form gets stuck{plan.recovery.provider === "omp" ? "" : `, $${plan.recovery.maximum_cost_usd.toFixed(2)} at most`}</label>{/if}
    {#if !demo && !plan.firefox_configured}<p class="error-banner">Firefox was not found. Install it, then restart rika!.</p>{/if}
  {:else if !error}<p role="status">Reading the plan…</p>{/if}
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  <footer>
    <button bind:this={cancel} type="button" class="button" onclick={() => dialog.close()}>Cancel</button>
    <button type="button" class="button primary" disabled={demo || busy || !plan?.job_ids.length || !plan.firefox_configured} title={demo ? "The demo opens no employer pages" : undefined} onclick={start}>Start</button>
  </footer>
</dialog>

<style>
  dialog {
    width: min(480px, calc(100vw - 24px));
  }
  dialog[open] {
    display: grid;
    gap: 14px;
  }
  h2,
  p {
    margin: 0;
  }
  p {
    color: var(--muted);
    line-height: 1.55;
    overflow-wrap: anywhere;
  }
  ul {
    max-height: 200px;
    margin: 0;
    padding: 0;
    overflow: auto;
    list-style: none;
  }
  li {
    padding: 4px 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  li span {
    margin-left: 8px;
    color: var(--muted);
  }
  label {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
  }
</style>
