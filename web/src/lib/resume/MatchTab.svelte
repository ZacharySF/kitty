<script lang="ts">
  import { untrack } from "svelte";
  import Icon from "../Icon.svelte";
  import Tile from "../ui/Tile.svelte";
  import { ask, tell } from "./api";
  import type { Against, Desk } from "./desk.svelte";
  import { feedback } from "./feedback";
  import { closestRole, count, titleAt } from "./parts";
  import Piles from "./Piles.svelte";
  import { bestRoles, fitPosting, fitRole, quality, rolesNamed, type Fit, type RoleRef } from "./score";
  import Score from "./Score.svelte";
  import type { Asked, Demand, Doc, JobRef, Matched, RoleList } from "./types";
  import Writer from "./Writer.svelte";

  /**
   * A resume held against what a job asks for: a job from the list, a posting pasted here, what the postings of a kind of
   * job or of a track ask for, or one recruiter's list for a role. A copy made for a job starts held against that job.
   */
  let { desk, doc }: { desk: Desk; doc: Doc } = $props();
  const start = $derived(desk.start!);
  const made = $derived<JobRef | undefined>(start.copies[desk.id]);
  const against = $derived<Against | null>(desk.against[desk.id] ?? (made ? { kind: "job", job: made } : null));
  const suggested = $derived(closestRole(doc.title, start.roles));

  type Answer = { lines: Asked[]; eligibility: string[]; said: string; url?: string };
  let answer = $state.raw<Answer | null>(null);
  let fit = $state.raw<Fit | null>(null);
  let typed = $state("");
  let jobs = $state.raw<JobRef[]>([]);
  let roles = $state.raw<RoleRef[]>([]);
  let best = $state.raw<(RoleRef & { value: number })[]>([]);

  async function held(one: Exclude<Against, { kind: "counted" }>): Promise<Answer> {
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
    if (!one || one.kind === "counted") return void (answer = null);
    let old = false;
    const timer = setTimeout(() => held(one).then((found) => { if (!old) answer = found; }, (error) => { if (!old) desk.warn(error); }), untrack(() => answer) ? 350 : 0);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  });
  // The score reads the page as it is drawn, so it follows the drawing.
  $effect(() => {
    const one = against;
    const asked = answer?.lines;
    if (!desk.own || !one || one.kind === "track" || one.kind === "role" || (one.kind !== "counted" && !asked)) return;
    let old = false;
    void Promise.all([desk.reading(), desk.known()]).then(([reading, known]) => {
      if (old) return;
      fit = one.kind === "counted" ? fitRole(reading, one.id, known) : fitPosting(reading, asked!, one.kind === "job" ? one.job : { title, company: "" }, known);
    }, (error) => { if (!old) desk.warn(error); });
    return () => (old = true);
  });
  $effect(() => {
    if (against || !desk.own) return;
    let going = true;
    void desk.reading().then((reading) => bestRoles(reading, () => going)).then((found) => { if (going) best = found; }, (error) => { if (going) desk.warn(error); });
    return () => (going = false);
  });
  $effect(() => {
    const q = typed.trim();
    if (against || !q) return void (roles = []);
    void desk.reading().then(({ kit }) => { if (q === typed.trim()) roles = rolesNamed(kit, q); }, () => {});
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
    answer = fit = null;
    desk.holdAgainst(one);
  }
  /** A whole posting was pasted, not words to find a job by. */
  function write(text: string) {
    if (text.length > 160 || text.trim().includes("\n")) hold({ kind: "posting", text });
    else typed = text;
  }
  const lines = $derived(fit?.lines ?? answer?.lines ?? null);
  const said = $derived(against?.kind === "counted" ? fit && `What ${count(fit.postings, "posting")} ask for` : answer?.said);
  const title = $derived(!against ? "" : against.kind === "job" ? against.job.title : against.kind === "posting" ? against.text.trim().split("\n")[0].slice(0, 90) : against.kind === "track" ? `${against.name} jobs` : against.name);
  const source = $derived(!said ? undefined : against?.kind === "counted" ? "https://intern.kalebkim.dev/resume" : answer?.url);

  let saving = $state(false);
  /** What stands here and what is wrong with the page, with numbers on a picture of it. */
  async function keep() {
    saving = true;
    try {
      const { doc } = desk.own!;
      const built = quality(await desk.reading(), (key) => titleAt(doc, key));
      const told = feedback({ heading: title, said: said || "", fit, built, lines: lines!, eligibility: answer?.eligibility ?? [], found: [...desk.found, ...built.findings] });
      const file = await tell<{ data: string; mime: string; filename: string }>("feedback", { id: desk.id, ...told });
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data), (letter) => letter.charCodeAt(0))], { type: file.mime }));
      Object.assign(document.createElement("a"), { href: url, download: file.filename }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      desk.warn(error);
    } finally {
      saving = false;
    }
  }
</script>

<div class="match">
  {#if against}
    <header>
      {#if against.kind === "job"}<Tile name={against.job.company} size={44} />{/if}
      <div>
        <h2>{title}</h2>
        <p>{#if source}<a href={source} target="_blank" rel="noreferrer">{said}</a>{:else}{said}{/if}</p>
      </div>
    </header>
    <div class="acts">
      {#if against.kind === "job" && made?.id !== against.job.id}<button type="button" class="button" title="A copy of this resume to change for this job alone" onclick={() => against.kind === "job" && void desk.tailor(against.job, desk.id)}>Copy for this job</button>{/if}
      <button type="button" class="button" onclick={() => hold(null)}>Change</button>
      {#if lines && desk.own}<button type="button" class="icon-button" aria-label="Save this as a PDF" title="Save this as a PDF" disabled={saving} onclick={() => void keep()}><Icon name="download" size={16} /></button>{/if}
    </div>
    {#if fit}<Score score={fit} name="Fit" />{/if}
    {#if lines}
      {#if lines.length}<Piles {desk} {lines} />{:else}<p class="faint">It names no skill this page knows.</p>{/if}
      {#if answer?.eligibility.length}
        <h3>Do you qualify?</h3>
        <ul>{#each answer.eligibility as text (text)}<li>{text}</li>{/each}</ul>
      {/if}
    {/if}
  {:else}
    <Writer value={typed} label="Find a role or a job, or paste a posting" placeholder={start.tracks ? "Find a role or a job, or paste a posting" : "Find a role, or paste a posting"} multiline focus={false} ontext={write} />
    {#if typed.trim() ? roles.length : best.length}
      <section>
        <h3>{typed.trim() ? "Roles" : "Fits best"}</h3>
        {#each typed.trim() ? roles : best as role (role.id)}<button type="button" class="pick choice" title={role.field} onclick={() => hold({ kind: "counted", id: role.id, name: role.name })}><span>{role.name}</span>{#if "value" in role}<i>{Math.round(Number(role.value) * 100)}</i>{/if}</button>{/each}
      </section>
    {/if}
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
  p > a {
    display: inline-block;
    padding-block: 3px;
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
    flex: 1;
    min-width: 0;
  }
  .pick > i {
    color: var(--muted);
    font-style: normal;
    font-variant-numeric: tabular-nums;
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
