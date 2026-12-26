<script lang="ts">
  import { untrack } from "svelte";
  import Tile from "../ui/Tile.svelte";
  import { ask, tell } from "./api";
  import type { Against, Desk } from "./desk.svelte";
  import { closestRole, count } from "./parts";
  import Piles from "./Piles.svelte";
  import type { Asked, Demand, Doc, JobRef, Matched, RoleList } from "./types";
  import Writer from "./Writer.svelte";

  /**
   * A resume held against what a job asks for: a job from the list, a posting pasted here, what the postings of a track
   * ask for, or one recruiter's list for a role. A copy made for a job starts held against that job.
   */
  let { desk, doc }: { desk: Desk; doc: Doc } = $props();
  const start = $derived(desk.start!);
  const made = $derived<JobRef | undefined>(start.copies[desk.id]);
  const against = $derived<Against | null>(desk.against[desk.id] ?? (made ? { kind: "job", job: made } : null));
  const suggested = $derived(closestRole(doc.title, start.roles));

  type Answer = { lines: Asked[]; eligibility: string[]; said: string; url?: string };
  let answer = $state.raw<Answer | null>(null);
  let typed = $state("");
  let jobs = $state.raw<JobRef[]>([]);

  async function held(one: Against): Promise<Answer> {
    const { id } = desk;
    if (one.kind === "job") return { ...(await ask<Matched>("match", { id, job: one.job.id })), said: one.job.company };
    if (one.kind === "posting") return { ...(await tell<Matched>("match", { id, posting: one.text })), said: "Pasted posting" };
    if (one.kind === "role") {
      const list = await ask<RoleList>("asks", { id, role: one.name });
      return { lines: list.lines, eligibility: [], said: `One recruiter's list, ${list.date}`, url: list.url };
    }
    const asked = await ask<Demand>("demand", { id, track: one.name });
    return { lines: asked.terms.map((term) => ({ text: `${count(term.postings, "posting")} of ${asked.postings}`, terms: [term] })), eligibility: [], said: `What ${count(asked.postings, "posting")} ask for` };
  }
  $effect(() => {
    const one = against;
    void desk.mark; // a change to the page changes what it shows
    if (!one) return void (answer = null);
    let old = false;
    const timer = setTimeout(() => held(one).then((found) => { if (!old) answer = found; }, (error) => { if (!old) desk.warn(error); }), untrack(() => answer) ? 350 : 0);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  });
  $effect(() => {
    const q = typed.trim();
    if (against || !start.tracks) return;
    let old = false;
    const timer = setTimeout(() => ask<{ jobs: JobRef[] }>("jobs", { q: q.slice(0, 100) }).then((found) => { if (!old) jobs = found.jobs; }, (error) => { if (!old) desk.warn(error); }), q ? 200 : 0);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  });

  function hold(one: Against | null) {
    typed = "";
    answer = null;
    desk.holdAgainst(one);
  }
  /** A whole posting was pasted, not words to find a job by. */
  function write(text: string) {
    if (text.length > 160 || text.trim().includes("\n")) hold({ kind: "posting", text });
    else typed = text;
  }
  const title = $derived(!against ? "" : against.kind === "job" ? against.job.title : against.kind === "posting" ? against.text.trim().split("\n")[0].slice(0, 90) : against.kind === "track" ? `${against.name} jobs` : against.name);
</script>

<div class="match">
  {#if against}
    <header>
      {#if against.kind === "job"}<Tile name={against.job.company} size={44} />{/if}
      <div>
        <h2>{title}</h2>
        <p>{#if answer?.url}<a href={answer.url} target="_blank" rel="noreferrer">{answer.said}</a>{:else}{answer?.said ?? ""}{/if}</p>
      </div>
    </header>
    <div class="acts">
      {#if against.kind === "job" && made?.id !== against.job.id}<button type="button" class="button" title="A copy of this resume to change for this job alone" onclick={() => against.kind === "job" && void desk.tailor(against.job, desk.id)}>Copy for this job</button>{/if}
      <button type="button" class="button" onclick={() => hold(null)}>Change</button>
    </div>
    {#if answer}
      {#if answer.lines.length}<Piles lines={answer.lines} />{:else}<p class="faint">It names no skill this page knows.</p>{/if}
      {#if answer.eligibility.length}
        <h3>Do you qualify?</h3>
        <ul>{#each answer.eligibility as text (text)}<li>{text}</li>{/each}</ul>
      {/if}
    {/if}
  {:else}
    <Writer value={typed} label="Find a job or paste a posting" placeholder={start.tracks ? "Find a job, or paste a posting" : "Paste a job posting"} multiline focus={false} ontext={write} />
    {#if jobs.length}
      <section>
        <h3>{typed.trim() ? "Jobs" : "Saved and queued"}</h3>
        {#each jobs as job (job.id)}<button type="button" class="pick choice" onclick={() => hold({ kind: "job", job })}><Tile name={job.company} size={36} /><span><b>{job.title}</b><small>{job.company}</small></span></button>{/each}
      </section>
    {/if}
    {#if !typed.trim()}
      {#if start.tracks?.length}
        <section>
          <h3>What your tracks ask for</h3>
          {#each start.tracks as track (track.name)}<button type="button" class="pick choice" onclick={() => hold({ kind: "track", name: track.name })}><span>{track.name}</span></button>{/each}
        </section>
      {/if}
      {#if start.roles.length}
        <section>
          <h3>One recruiter's lists</h3>
          {#each [suggested, ...start.roles.filter((role) => role !== suggested)].filter((role) => role !== undefined) as role (role)}<button type="button" class="pick choice" onclick={() => hold({ kind: "role", name: role })}><span>{role}</span></button>{/each}
        </section>
      {/if}
    {/if}
  {/if}
</div>

<style>
  .match {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
    padding: 18px 20px 48px;
  }
  header,
  .acts {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  header > div {
    min-width: 0;
  }
  .acts {
    gap: 8px;
  }
  h2 {
    margin: 0;
    font-size: calc(var(--fs-control) + 5px);
    font-weight: 650;
    text-wrap: balance;
  }
  h3 {
    margin: 8px 0 4px;
    font-size: inherit;
  }
  p {
    margin: 0;
  }
  .faint {
    color: var(--subtle);
  }
  ul {
    margin: 0;
    padding-left: 18px;
    color: var(--muted);
  }
  section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .pick {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 36px;
    margin: 0 -10px;
    padding: 7px 10px;
    border-radius: min(10px, var(--r-card));
    background: none;
    text-align: start;
  }
  .pick > span {
    min-width: 0;
  }
  .pick :is(b, small) {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pick b {
    font-weight: 600;
    line-height: 1.35;
  }
  .pick small {
    color: var(--muted);
    font-size: var(--fs-control);
  }
</style>
