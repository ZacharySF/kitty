<script lang="ts">
  import { api, safeUrl, type Job, type JobDetail } from "../api";
  import Icon from "../Icon.svelte";
  import Loader from "../Loader.svelte";
  import { useFocus } from "../rika/focus.svelte";
  import Tile from "../ui/Tile.svelte";
  import type { View } from "../workspace";
  import { told } from "./filters";
  import { blocks, due, dueSoon, reason, shortDate } from "./words";

  /** The job being read: what it is, Apply or Skip, why it fits, and the posting's own text. */
  let { id, busy, onback, ondecide, onsave, onview }: {
    id: number;
    busy: boolean;
    /** Phones: back to the list. */
    onback: () => void;
    ondecide: (job: Job, to: "queued" | "skipped") => void;
    onsave: (job: Job) => Promise<void>;
    onview: (view: View) => void;
  } = $props();
  type Fit = { skills: { term: string; covered: string | null }[] };
  let job = $state<JobDetail | null>(null);
  let fit = $state<Fit | null>(null);
  let error = $state("");
  const url = $derived(job && safeUrl(job.url));
  const why = $derived(job ? reason(job) : "");
  const deadline = $derived(job?.deadline_at ?? job?.facts?.deadline);
  const facts = $derived(job?.facts ? told(job.facts, job.is_active ? shortDate(job.last_seen_at) : "") : []);
  useFocus(() => job && { kind: "job", id: job.id, title: `${job.title} at ${job.company}`, detail: [job.location, job.tier && `rank ${job.tier}`, job.status || job.queue_state].filter(Boolean).join(" · ") });

  $effect(() => {
    const wanted = id;
    void api<JobDetail>(`/jobs/${wanted}`).then((found) => { if (wanted === id) job = found; }, (cause) => (error = cause.message));
    // What the resumes cover takes a look at them; the page stands without it.
    void api<{ jobs: Fit[] }>(`/jobs/fit?ids=${wanted}`).then((found) => { if (wanted === id) fit = found.jobs[0] ?? null; }, () => {});
  });
  const place = (item: JobDetail) => [item.location, item.is_remote && "Remote"].filter(Boolean).join(", ");
  async function save() {
    if (!job) return;
    await onsave(job);
    job = await api<JobDetail>(`/jobs/${id}`);
  }
  /** a, x, s and o; false for any other key. */
  export function act(key: string): boolean {
    if (!job || job.application || busy) return false;
    if (key === "a" && job.queue_state !== "queued") ondecide(job, "queued");
    else if (key === "x" && job.queue_state !== "skipped") ondecide(job, "skipped");
    else if (key === "s") void save();
    else if (key === "o" && url) window.open(url, "_blank", "noopener,noreferrer");
    else return false;
    return true;
  }
</script>

<article aria-busy={!job}>
  <button type="button" class="back text-button" onclick={onback}><Icon name="chevron-right" size={16} />Jobs</button>
  {#if error}<p class="error-banner" role="alert">{error}</p>
  {:else if !job}<Loader label="Opening the job…" />
  {:else}
    <Tile name={job.company} size={60} />
    <h2 class="title">{job.title}</h2>
    <p class="company">{job.company}</p>
    <ul class="facts" aria-label="At a glance">
      {#if place(job)}<li><Icon name="location" size={15} />{place(job)}</li>{/if}
      {#if deadline}<li class:soon={dueSoon(deadline)}><Icon name="clock" size={15} />{due(deadline)}</li>{/if}
      {#if job.facts?.pay}<li>{job.facts.pay}</li>{/if}
      {#if job.posted_at}<li>Posted {shortDate(job.posted_at)}</li>{/if}
    </ul>
    <div class="acts">
      <div class="main">
        {#if job.application}<button type="button" class="button big" onclick={() => onview("pipeline")}>Applied, see it in Track</button>
        {:else if job.queue_state === "queued"}<button type="button" class="button big" onclick={() => onview("queue")}>In Apply</button>
        {:else}<button type="button" class="button big primary" disabled={busy || !job.is_active} title={job.is_active ? "a" : "The posting has closed"} onclick={() => ondecide(job!, "queued")}>Apply</button>{/if}
        {#if !job.application && job.queue_state !== "skipped"}<button type="button" class="button big" disabled={busy} title="x" onclick={() => ondecide(job!, "skipped")}>Skip</button>{/if}
        <button type="button" class="button big star" aria-label="Save" aria-pressed={job.favorite} title="s" disabled={busy} onclick={save}><Icon name="favorites" size={17} /></button>
      </div>
      {#if !job.is_active}<span class="closed">Posting closed</span>
      {:else if url}<a class="button big" href={url} target="_blank" rel="noopener noreferrer">Posting<Icon name="external" size={15} /></a>{/if}
    </div>
    {#if why}<p class="why">{why}</p>{/if}
    {#if facts.length}
      <dl>
        {#each facts as [name, text] (name)}
          <div><dt>{name}</dt><dd>{text}{#if name === "Who can apply" && job.facts?.who}<q>{job.facts.who}</q>{/if}</dd></div>
        {/each}
      </dl>
    {/if}
    {#if job.description}
      <h3 class="part">About the job</h3>
      {#each blocks(job.description) as block, index (index)}
        {#if block.list}<ul class="points">{#each block.lines as line, at (at)}<li>{line}</li>{/each}</ul>
        {:else}<p class="text">{#each block.lines as line, at (at)}{#if at}<br />{/if}{line}{/each}</p>{/if}
      {/each}
    {/if}
    {#if fit?.skills?.length}
      <h3 class="part">Skills</h3>
      <ul class="skills">{#each fit.skills as skill (skill.term)}<li class:yours={skill.covered}>{#if skill.covered}<Icon name="check" size={14} />{/if}{skill.term}{#if skill.covered}<span class="sr-only">, you have it</span>{/if}</li>{/each}</ul>
    {/if}
  {/if}
</article>

<style>
  article {
    height: 100%;
    padding: 36px max(34px, calc((100% - 652px) / 2)) 60px;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .back {
    display: none;
  }
  .title {
    margin: 18px 0 4px;
    font: 680 30px / 1.2 var(--font-ui);
    letter-spacing: -0.02em;
    overflow-wrap: anywhere;
  }
  .company {
    margin: 0;
    color: var(--muted);
    font-size: 17px;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
    margin: 18px 0 24px;
    font-size: 14.5px;
  }
  .facts li {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .facts .soon {
    color: var(--warning);
  }
  .acts,
  .main {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .acts {
    justify-content: space-between;
    margin-bottom: 30px;
  }
  .star {
    width: 42px;
    padding: 0;
  }
  :global(:root body) .star[aria-pressed="true"]:not(:global(.primary)) {
    border-color: transparent;
    background: var(--wash);
    color: var(--accent);
  }
  .star[aria-pressed="true"] :global(path) {
    fill: currentColor;
  }
  .closed {
    color: var(--muted);
  }
  .why {
    margin: 0;
    padding: 15px 18px;
    border-radius: var(--r-card);
    background: color-mix(in srgb, var(--accent) 9%, transparent);
    color: var(--ink);
    font-size: 15px;
    line-height: 1.55;
  }
  dl {
    display: grid;
    gap: 9px;
    margin: 24px 0 0;
    font-size: 14.5px;
    line-height: 1.5;
  }
  dl div {
    display: grid;
    grid-template-columns: 168px minmax(0, 1fr);
    gap: 16px;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  q {
    display: block;
    color: var(--muted);
    quotes: "“" "”";
  }
  .part {
    margin: 26px 0 8px;
    font: 650 17px / 1.3 var(--font-ui);
  }
  .text,
  .points {
    margin: 0 0 10px;
    color: color-mix(in srgb, var(--ink) 88%, transparent);
    font-size: 15.5px;
    line-height: 1.65;
    overflow-wrap: anywhere;
  }
  .points {
    padding-left: 20px;
    list-style: disc;
  }
  .skills {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .skills li {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 12px;
    border-radius: min(15px, var(--r-panel) * 2);
    background: var(--wash);
    font-size: 13.5px;
  }
  .skills .yours {
    background: color-mix(in srgb, var(--success) 20%, transparent);
  }
  @media (max-width: 760px) {
    article {
      padding: 10px 18px 96px;
    }
    .back {
      display: inline-flex;
      margin-bottom: 10px;
    }
    .back :global(svg) {
      rotate: 180deg;
    }
    .title {
      font-size: 25px;
    }
    dl div {
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
    }
    .main {
      position: absolute;
      inset: auto 0 0;
      z-index: 2;
      padding: 12px 18px;
      border-top: 1px solid var(--hairline);
      background: var(--solid-panel);
    }
    .main .button:not(.star) {
      flex: 1;
    }
  }
</style>
