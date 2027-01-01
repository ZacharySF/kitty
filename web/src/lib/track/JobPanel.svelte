<script lang="ts">
  import { onMount } from "svelte";
  import { api, safeUrl, type JobDetail } from "../api";
  import { dayWords } from "../dayWords";
  import Icon from "../Icon.svelte";
  import Loader from "../Loader.svelte";
  import { useFocus } from "../rika/focus.svelte";
  import Select from "../ui/Select.svelte";
  import AddReminder from "./AddReminder.svelte";
  import { ENDS, STAGES, stageLabel, timeline, type Card, type Reminder } from "./board";
  import Panel from "./Panel.svelte";
  import ReminderRow from "./ReminderRow.svelte";
  import type { Run } from "./run";

  /** One application: its stage, what happened, a note, and what to remember. */
  let { card, reminders, run, onstage, onposting, onclose }: {
    card: Card;
    /** This job's own, soonest first. */
    reminders: Reminder[];
    run: Run;
    onstage: (stage: string) => void;
    /** The job as it was found, with its description. */
    onposting: () => void;
    onclose: () => void;
  } = $props();
  let job = $state<JobDetail | null>(null);
  /** An older kind of reminder the application itself holds: one step and its day. */
  let step = $state<{ next_action_at: string | null; next_action_note: string | null } | null>(null);
  let error = $state("");
  let note = $state("");
  let saved = "";
  let said = $state("");
  let all = $state(false);
  useFocus(() => ({ kind: "application", id: card.job_id, title: `${card.title} at ${card.company_name}`, detail: stageLabel(card.status) }));

  // The applications load again after every change, and with them what is shown here.
  $effect(() => {
    void card;
    let gone = false;
    Promise.all([api<JobDetail>(`/jobs/${card.job_id}`), api<{ application: typeof step }>(`/job-tools/${card.job_id}`)]).then(([detail, tools]) => {
      if (gone) return;
      if (!job) note = saved = detail.my_notes ?? "";
      job = detail;
      step = tools.application;
    }, (cause: Error) => { if (!gone) error = cause.message; });
    return () => (gone = true);
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  async function save() {
    clearTimeout(timer);
    const value = note;
    if (!job || value === saved) return;
    try {
      await api(`/jobs/${card.job_id}`, { action: "notes", value });
      saved = value;
      error = "";
      said = "Saved";
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  function typed() {
    said = "";
    clearTimeout(timer);
    timer = setTimeout(() => void save(), 700);
  }
  onMount(() => () => void save());
  const url = $derived(job && safeUrl(job.url));
</script>

<Panel title={card.title} {onclose}>
  <p class="company">{card.company_name}</p>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  <div class="links">
    {#if url}<a href={url} target="_blank" rel="noopener noreferrer">Posting<Icon name="external" size={13} /></a>{/if}
    <button type="button" class="text-button" onclick={onposting}>Description</button>
  </div>
  <div class="stage"><span>Stage</span>
    <Select label="Stage" kind="list" value={card.status} onchange={onstage}
      options={[...STAGES, ...ENDS].map((stage) => ({ value: stage.id, label: stage.label }))} /></div>

  {#if !job}{#if !error}<Loader label="Opening…" />{/if}
  {:else}
    <ol aria-label="What happened">
      {#each timeline(job.application?.history ?? []) as event (event.id)}
        <li><span>{stageLabel(event.to_status ?? event.status ?? "")}{#if event.to_status === "applied" && job.resume}<small>with {job.resume.label}</small>{/if}</span><time datetime={event.occurred_at}>{dayWords(event.occurred_at)}</time></li>
      {/each}
    </ol>

    <h3>Reminders</h3>
    <ul>
      {#if step?.next_action_at}<li class="step">
          <input type="checkbox" aria-label={`Done: ${step.next_action_note || "Next step"}`} onchange={() => run(() => api(`/job-tools/${card.job_id}`, { action: "next_action", value: "", note: "" }))} />
          <span>{step.next_action_note || "Next step"}<time datetime={step.next_action_at}>{dayWords(step.next_action_at)}</time></span>
        </li>{/if}
      {#each all ? reminders : reminders.slice(0, 1) as item (item.id)}<ReminderRow {item} {run} />{/each}
    </ul>
    {#if reminders.length > 1}<button type="button" class="text-button" onclick={() => (all = !all)}>{all ? "Show less" : `${reminders.length - 1} more`}</button>{/if}
    <AddReminder {run} job={card.job_id} status={card.status} />

    <h3><label for={`note-${card.job_id}`}>Note</label><small role="status">{said}</small></h3>
    <textarea id={`note-${card.job_id}`} rows="6" maxlength="20000" bind:value={note} oninput={typed} onblur={save} placeholder="People, questions, what to say"></textarea>
  {/if}
</Panel>

<style>
  .company {
    margin: 3px 0 0;
    color: var(--muted);
    font-size: 15px;
  }
  .error-banner {
    margin: 12px 0 0;
  }
  .links {
    display: flex;
    align-items: center;
    gap: 18px;
    margin-top: 8px;
  }
  .links a {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-weight: 500;
    text-decoration: none;
  }
  .stage {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    margin-top: 16px;
    color: var(--muted);
  }
  ol,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  ol {
    margin-top: 14px;
  }
  ol li,
  .step {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 32px;
  }
  .step {
    min-height: 44px;
  }
  .step span {
    flex: 1;
  }
  .step time {
    margin-left: 8px;
  }
  small {
    margin-left: 8px;
    color: var(--subtle);
    font-size: 13px;
    font-weight: 400;
  }
  time {
    color: var(--muted);
  }
  h3 {
    margin: 26px 0 6px;
    font-size: 15px;
  }
  textarea {
    width: 100%;
    resize: vertical;
  }
</style>
