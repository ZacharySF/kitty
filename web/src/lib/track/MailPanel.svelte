<script lang="ts">
  import { api, type TaskRecord } from "../api";
  import { dayWords } from "../dayWords";
  import TaskStatus from "../TaskStatus.svelte";
  import { news, stageLabel } from "./board";
  import { untrack } from "svelte";
  import type { Mail, Proposal } from "./mail";
  import Panel from "./Panel.svelte";
  import type { Run } from "./run";

  /** What recruiting email says happened. Nothing changes until you say Yes. */
  let { mail, check, demo, run, onclose }: { mail: Mail; /** Opened by Check email: read the mail straight away. */ check: boolean; demo: boolean; run: Run; onclose: () => void } = $props();
  let task = $state<TaskRecord | null>(null);
  let doing = $state("");
  const running = $derived(task?.status === "running");

  const start = (label: string, path: string, body: Record<string, unknown> = {}) => run(async () => {
    doing = label;
    task = (await api<{ task: TaskRecord }>(path, { confirm: true, ...body })).task;
  });
  const read = () => start("Checking email", "/mail/check", { days: 30 });
  if (untrack(() => check && mail.ready && !demo)) void read();

  const yes = (item: Proposal) => run(async () => {
    await api(`/mail/proposals/${item.event_id}/confirm`, { confirm: true });
    return { said: `${item.company}: ${stageLabel(item.to_status)}`, undo: () => api(`/job-tools/${item.job_id}`, { action: "undo" }) };
  });
  const no = (item: Proposal) => run(() => api(`/mail/proposals/${item.event_id}/reject`, { confirm: true }));
</script>

<Panel title="Email" {onclose}>
  <TaskStatus {task} label={doing} compact={false} oncomplete={(done) => { task = done.error ? done : null; void run(async () => {}); }} />
  {#if mail.last_check?.error && !running}<p class="error-banner" role="alert">{mail.last_check.error}</p>{/if}
  <ul>
    {#each mail.proposals as item (item.event_id)}
      <li class="slab">
        <p class="news">{news(item.company, item.to_status)}</p>
        <p class="muted">{item.title}{#if item.evidence}<q>{item.evidence}</q>{/if}</p>
        <div>
          <button type="button" class="button primary" aria-label={`Yes: ${news(item.company, item.to_status)}`} onclick={() => yes(item)}>Yes</button>
          <button type="button" class="button" aria-label={`No: ${news(item.company, item.to_status)}`} title="Its stage stays as it is" onclick={() => no(item)}>No</button>
          <time datetime={item.occurred_at}>{dayWords(item.occurred_at)}</time>
        </div>
      </li>
    {/each}
  </ul>
  {#if !mail.client_present}
    <h3>Connect Gmail</h3>
    <ol>
      <li>In Google Cloud, make a project and turn on the Gmail API.</li>
      <li>On the consent screen, add yourself as a test user.</li>
      <li>Make a “Desktop app” client and save its file as <code>config/gmail_client.json</code>.</li>
    </ol>
    <button type="button" class="button" onclick={() => run(async () => {})}>I did this</button>
  {:else if !mail.ready}
    <p class="muted">Rika may only read your mail.</p>
    <button type="button" class="button" disabled={demo || running} onclick={() => start("Waiting for Google", "/mail/auth")}>{mail.token_present ? "Connect Gmail again" : "Connect Gmail"}</button>
  {:else}
    {#if !mail.proposals.length && !running && !mail.last_check?.error}<p class="muted">Nothing new{mail.last_check ? `. Checked ${dayWords(mail.last_check.started_at)}` : ""}</p>{/if}
    <button type="button" class="button" disabled={demo || running} onclick={read}>Check email</button>
    {#if mail.last_check?.error}<button type="button" class="button" disabled={demo || running} onclick={() => start("Waiting for Google", "/mail/auth")}>Connect Gmail again</button>{/if}
  {/if}
</Panel>

<style>
  ul,
  ol {
    margin: 18px 0;
    padding: 0;
  }
  ul {
    display: grid;
    gap: 10px;
    list-style: none;
  }
  .slab {
    padding: 14px 16px;
  }
  .news {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .slab .muted {
    margin: 2px 0 12px;
    font-size: 13.5px;
    overflow-wrap: anywhere;
  }
  q {
    display: block;
    margin-top: 6px;
    quotes: none;
  }
  .slab div {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  time {
    margin-left: auto;
    color: var(--subtle);
    font-size: 13px;
  }
  h3 {
    margin: 26px 0 0;
  }
  ol {
    padding-left: 20px;
    color: var(--muted);
    line-height: 1.6;
  }
  .error-banner {
    margin: 14px 0 0;
  }
</style>
