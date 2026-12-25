<script lang="ts">
  import { api, type JobDetail, type Resume } from "../api";
  import Select from "../ui/Select.svelte";
  import Tile from "../ui/Tile.svelte";
  import type { View } from "../workspace";
  import { tailorForJob } from "../workshopHandoff";
  import Answers from "./Answers.svelte";
  import { NEXT, type Next, type Standing } from "./apply";
  import { shortDate } from "./words";

  /** One job to apply to: where its form stands and the one next thing; pressing it shows the rest. */
  let { job, standing, resumes, demo, open, busy, filled, onopen, onnext, onremove, onchanged, onteach, onview }: {
    job: JobDetail;
    standing: Standing;
    resumes: Resume[];
    demo: boolean;
    open: boolean;
    /** Another form is being filled in: Rika does one at a time. */
    busy: boolean;
    /** The fields the last fill put in. */
    filled: string[];
    onopen: () => void;
    onnext: (what: Next) => void;
    onremove: () => void;
    onchanged: () => Promise<void>;
    onteach?: () => void;
    onview: (view: View) => void;
  } = $props();
  const uid = $props.id();
  // svelte-ignore state_referenced_locally
  let notes = $state(job.my_notes ?? "");
  let error = $state("");
  const waits = $derived(busy && ["fill", "again", "open", "restart"].includes(standing.next ?? ""));
  const asking = $derived(standing.next === "answer");
  /** A form she stopped in, or one already opened, can always be opened (again). */
  const reopen = $derived(standing.step === 0 || !standing.next || ["open", "site", "stop", "restart"].includes(standing.next) ? null : standing.next === "sent" && standing.step === 1 ? "site" : "open");
  async function save(body: Record<string, unknown>) {
    error = "";
    try {
      await api(`/jobs/${job.id}`, body);
      await onchanged();
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
</script>

<article class="slab" class:open aria-label={`${job.title}, ${job.company}`}>
  <div class="top">
    <button type="button" class="head" aria-expanded={open} aria-controls={`${uid}-rest`} onclick={onopen}>
      <Tile name={job.company} size={52} />
      <span class="text">
        <b>{job.title}</b>
        <span class="who">{[job.company, job.deadline_at && `Due ${shortDate(job.deadline_at)}`].filter(Boolean).join(" · ")}</span>
        <span class="stand" class:ask={standing.ask}>{standing.words}</span>
      </span>
    </button>
    <span class="bar" role="img" aria-label={["Not filled in yet", "Being filled in", "Filled in, not sent"][standing.step]}>
      {#each [0, 1, 2] as part (part)}<i class:done={part < standing.step} class:now={part === standing.step}></i>{/each}
    </span>
    {#if standing.next && !(open && asking) && !(open && standing.next === "resume")}<button type="button" class="button big" disabled={waits} title={waits ? "When Rika is done with the others" : undefined} onclick={() => onnext(standing.next!)}>{NEXT[standing.next]}</button>{/if}
  </div>
  {#if open}
    <div class="rest" id={`${uid}-rest`}>
      {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
      {#if asking}<Answers questions={standing.questions} ondone={onchanged} />{/if}
      <div class="line">
        <span class="name">Resume</span>
        <Select label="Resume" kind="list" placeholder="Choose…" value={String(job.resume?.id ?? "")} onchange={(value) => void save({ action: "resume", value: Number(value) })}
          options={resumes.map((item) => ({ value: String(item.id), label: item.label, hint: item.available || demo ? undefined : "No PDF", disabled: !item.available && !demo }))} />
        <button type="button" class="button" title="Opens the Resume Workshop with this job" onclick={() => {
          tailorForJob({ id: job.id, company: job.company, title: job.title });
          onview("workshop");
        }}>Tailor</button>
      </div>
      <div class="line">
        <span class="name">{filled.length ? "Filled in" : "Rika types"}</span>
        <p>{(filled.length ? filled : ["Your details and saved answers"]).join(", ")}</p>
      </div>
      <label class="line" for={`${uid}-notes`}><span class="name">Notes</span>
        <textarea id={`${uid}-notes`} rows="2" bind:value={notes} placeholder="People, questions, what to say" onchange={() => void save({ action: "notes", value: notes })}></textarea></label>
      <div class="foot">
        {#if reopen}<button type="button" class="text-button quiet" disabled={busy && reopen === "open"} onclick={() => onnext(reopen!)}>{NEXT[reopen]}</button>{/if}
        {#if standing.next !== "sent"}<button type="button" class="text-button quiet" onclick={() => onnext("sent")}>{NEXT.sent}</button>{/if}
        <button type="button" class="text-button quiet" onclick={onremove}>Remove</button>
        {#if onteach}<button type="button" class="text-button quiet" onclick={onteach}>Teach Rika this form</button>{/if}
      </div>
    </div>
  {/if}
</article>

<style>
  .top {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 118px auto;
    align-items: center;
    gap: 0 18px;
    padding-right: 20px;
  }
  .head {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr);
    align-items: center;
    gap: 18px;
    padding: 18px 0 18px 20px;
    border-radius: var(--r-card);
    background: none;
    text-align: left;
  }
  .text {
    min-width: 0;
  }
  .text > * {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  b {
    font: 620 17px / 1.3 var(--font-ui);
    white-space: nowrap;
  }
  .who {
    color: var(--muted);
    font-size: 14.5px;
    white-space: nowrap;
  }
  .stand {
    margin-top: 5px;
    font-size: 14.5px;
  }
  .stand.ask {
    color: var(--warning);
  }
  .bar {
    display: flex;
    gap: 5px;
  }
  .bar i {
    flex: 1;
    height: 5px;
    border-radius: min(3px, var(--r-panel));
    background: color-mix(in srgb, var(--ink) 13%, transparent);
  }
  .bar .done {
    background: var(--accent);
  }
  .bar .now {
    background: color-mix(in srgb, var(--accent) 45%, transparent);
  }
  .rest {
    display: grid;
    gap: 16px;
    padding: 4px 20px 16px 90px;
    animation: rest-in var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  @keyframes rest-in {
    from { opacity: 0; }
  }
  .line {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px 10px;
    font-size: 14.5px;
  }
  .name {
    width: 88px;
    color: var(--muted);
  }
  .line p,
  textarea {
    flex: 1;
    min-width: 200px;
  }
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .line :global(.select-trigger) {
    min-width: 200px;
  }
  textarea {
    resize: vertical;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
  }
  .quiet {
    color: var(--muted);
  }
  .quiet:hover {
    color: var(--ink);
  }
  @media (max-width: 760px) {
    .top {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0 16px;
      padding: 0 14px 14px;
    }
    .head {
      grid-column: 1 / -1;
      grid-template-columns: 52px minmax(0, 1fr);
      gap: 14px;
      padding: 14px 0;
    }
    b {
      white-space: normal;
    }
    .bar {
      max-width: 118px;
    }
    .rest {
      padding: 0 14px 14px;
    }
    .name {
      width: 100%;
    }
  }
</style>
