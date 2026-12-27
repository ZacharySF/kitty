<script lang="ts">
  import { untrack } from "svelte";
  import Icon from "../Icon.svelte";
  import { seekJobs } from "../jobs/handoff.svelte";
  import Tile from "../ui/Tile.svelte";
  import { ask, tell } from "./api";
  import Bars from "./Bars.svelte";
  import type { Against, Desk } from "./desk.svelte";
  import * as eyes from "./eyes";
  import { feedback } from "./feedback";
  import Fold from "./Fold.svelte";
  import { SECONDS } from "./kit";
  import { brief, closestRole, count, piles, titleAt } from "./parts";
  import Piles from "./Piles.svelte";
  import Posting from "./Posting.svelte";
  import RolePicker from "./RolePicker.svelte";
  import { fitPosting, fitRole, quality, startingRole, type Fit, type Quality, type Work } from "./score";
  import Score from "./Score.svelte";
  import Todo from "./Todo.svelte";
  import type { Asked, Demand, Doc, Finding, JobRef, Matched, Read, RoleList } from "./types";

  /**
   * How a resume does: against a kind of job, a job from the list or a posting pasted here, and as a page whatever the job.
   * It says what to do first, then everything by kind. The numbers and the advice are those of kalebtkim/internships; what
   * is true about the person, and where on the page to say it, comes from here. A copy made for a job starts held against
   * that job, any other resume against the role it is called after.
   */
  let { desk, doc, alone }: { desk: Desk; doc: Doc; alone: boolean } = $props();
  const start = $derived(desk.start!);
  const made = $derived<JobRef | undefined>(start.copies[desk.id]);
  const against = $derived<Against | null>(desk.against[desk.id] ?? (made ? { kind: "job", job: made } : null));

  type Answer = { lines: Asked[]; eligibility: string[]; said: string; url?: string };
  let answer = $state.raw<Answer | null>(null);
  let fit = $state.raw<Fit | null>(null);
  let built = $state.raw<Quality | null>(null);
  let read = $state.raw<Read | null>(null);
  let listed = $state.raw<RoleList | null>(null);

  async function held(one: Exclude<Against, { kind: "counted" }>): Promise<Answer> {
    const { id } = desk;
    if (one.kind === "job") return { ...(await ask<Matched>("match", { id, job: one.job.id })), said: one.job.company };
    if (one.kind === "posting") return { ...(await tell<Matched>("match", { id, posting: one.text })), said: "" };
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
  // The numbers read the page as it is drawn, so they follow the drawing.
  $effect(() => {
    const one = against;
    const asked = answer?.lines;
    if (!desk.own) return;
    const { doc } = desk.own;
    let old = false;
    void Promise.all([desk.reading(), desk.known()]).then(([reading, known]) => {
      if (old) return;
      built = quality(reading, (key) => titleAt(doc, key));
      if (one?.kind === "counted") fit = fitRole(reading, one.id, known);
      else if (one?.kind === "job" && asked) fit = fitPosting(reading, asked, one.job, known);
      else if (one?.kind === "posting" && asked) fit = fitPosting(reading, asked, { title, company: "" }, known, one.without);
    }, (error) => { if (!old) desk.warn(error); });
    return () => (old = true);
  });
  $effect(() => {
    if (against || !desk.own) return;
    let going = true;
    void desk.reading().then((reading) => startingRole(reading, doc.title, () => going)).then((role) => {
      if (going && role) hold({ kind: "counted", id: role.id, name: role.name });
    }, (error) => { if (going) desk.warn(error); });
    return () => (going = false);
  });
  $effect(() => {
    const { id } = desk;
    void desk.drawn?.page.mark; // the finished page is what a form reads
    let old = false;
    const timer = setTimeout(() => ask<Read>("reads", { id }).then((found) => { if (!old) read = found; }, (error) => { if (!old) desk.warn(error); }), 400);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  });
  const list = $derived(against?.kind === "counted" && start.roles.length ? closestRole(against.name, start.roles) : undefined);
  $effect(() => {
    const [role, { id }] = [list, desk];
    void desk.mark;
    if (!role) return void (listed = null);
    let old = false;
    void ask<RoleList>("asks", { id, role }).then((found) => { if (!old) listed = found; }, (error) => { if (!old) desk.warn(error); });
    return () => (old = true);
  });

  function hold(one: Against | null) {
    if (one?.kind !== "posting") answer = null;
    fit = null;
    desk.holdAgainst(one);
  }
  const lines = $derived(fit?.lines ?? (against?.kind === "counted" ? null : answer?.lines) ?? null);
  const title = $derived(!against ? "Finding its role…" : against.kind === "job" ? against.job.title : against.kind === "posting" ? against.text.trim().split("\n")[0].slice(0, 90) : against.kind === "track" ? `${against.name} jobs` : against.name);
  const said = $derived(fit?.from || answer?.said || "");
  const source = $derived(against?.kind === "counted" ? "https://github.com/kalebtkim/internships#reviewer" : answer?.url);

  /* ---- what to do ---- */

  const found = $derived([...desk.found, ...(built?.findings ?? [])]);
  const [errors, warnings, notes] = $derived(["error", "warn", "info"].map((level) => found.filter((one) => one.level === level)));
  /** What is printed at the top and does not reach a form. */
  const unread = $derived.by(() => {
    if (!read) return [];
    const printed = { name: Boolean(doc.name), email: doc.contact.some((one) => one.text.includes("@")), phone: doc.contact.some((one) => one.text.replace(/\D/g, "").length >= 10 && !/[/.]\w/.test(one.text)) };
    return (["name", "email", "phone"] as const).filter((field) => printed[field] && !read!.fields[field]);
  });
  const rows = (all: Finding[]) => all.map((one) => ({ title: one.key ? one.where : "Whole page", why: brief(one), key: one.key }));
  /** What keeps the PDF from being exported comes before any advice. */
  const first = $derived([
    ...(errors.length ? [{ title: errors.length === 1 ? errors[0].where : `Correct ${errors.length} claims before you export`, why: brief(errors[0]), key: errors[0].key }] : []),
    ...(fit?.todo ?? []),
  ].slice(0, 5));
  const VERDICT: Record<Work["about"], { note: string; tone: "good" | "warn" }> = {
    yes: { note: "About this role", tone: "good" }, partly: { note: "Partly", tone: "warn" }, no: { note: "Not much", tone: "warn" }, unsaid: { note: "Not counted", tone: "warn" },
  };
  const work = $derived((fit?.work ?? []).map(({ name, about, why, key }) => ({ title: name, why, key, ...VERDICT[about] })));
  const sorted = $derived(lines && piles(lines));
  const qualify = $derived([...(fit?.eligibility ?? []), ...(answer?.eligibility ?? [])]);

  let saving = $state(false);
  /** What stands here, with numbers on a picture of the page. */
  async function keep() {
    saving = true;
    try {
      const { page } = desk.own!;
      const { picture } = eyes.simulate(await desk.reading(), SECONDS);
      const told = feedback({
        heading: title, said, fit, built: built!, lines: lines ?? [], eligibility: qualify, found, first,
        heat: page.pages.map((_, at) => eyes.png(picture, page.size, at)),
      });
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

<div class="review">
  <header>
    {#if against?.kind === "job"}<Tile name={against.job.company} size={44} />{/if}
    <div>
      <h2><RolePicker {desk} {title} onhold={hold} /></h2>
      {#if said}<p title={fit?.employers ? `At ${fit.employers} employers` : undefined}>{#if source}<a href={source} target="_blank" rel="noreferrer">{said}</a>{:else}{said}{/if}</p>{/if}
    </div>
  </header>
  <div class="acts">
    <Posting {desk} {fit} onhold={hold} />
    {#if against?.kind === "job" && made?.id !== against.job.id}<button type="button" class="button" title="A copy of this resume to change for this job alone" onclick={() => against.kind === "job" && void desk.tailor(against.job, desk.id)}>Copy for this job</button>{/if}
    {#if built && lines}<button type="button" class="icon-button" aria-label="Save this as a PDF" title="Save this as a PDF" disabled={saving} onclick={() => void keep()}><Icon name="download" size={16} /></button>{/if}
  </div>

  {#if built}
    <div class="scores">
      {#if fit}<Score score={fit} name="Fit" />{/if}
      <Score score={built} name="Quality" />
    </div>
  {/if}
  {#if fit}<Bars bars={fit.bars} />{/if}

  {#if fit}<section aria-label="In short"><h3>In short</h3>{#each fit.brief as line (line)}<p>{line}</p>{/each}</section>{/if}
  {#if first.length}<section aria-label="Do these first"><h3>Do these first</h3><Todo {desk} rows={first} numbered /></section>{/if}

  <div>
    {#if sorted}
      <Fold {desk} name="Skills" count={sorted.bank.length + sorted.listed.length} open>
        {#if lines!.some((line) => line.terms.length)}<Piles {desk} lines={lines!} />{:else}<p>It names no skill this page knows.</p>{/if}
        {#if fit?.read.length && (sorted.bank.length || sorted.listed.length || sorted.missing.length)}
          <h4>Most recruiters read these lines first</h4>
          <Todo {desk} rows={fit.read.map((one) => ({ why: one.text, key: one.key }))} />
        {/if}
      </Fold>
    {/if}
    {#if work.length}<Fold {desk} name="Your work" count={work.filter((one) => one.tone === "warn").length}><Todo {desk} rows={work} /></Fold>{/if}
    <Fold {desk} name="Layout and wording" count={errors.length + warnings.length + unread.length}>
      {#if built}<Bars bars={built.bars} />{/if}
      {#if unread.length}<p class="unread">A form cannot read your {unread.join(" or ")}.</p>{/if}
      {#if errors.length + warnings.length}<Todo {desk} rows={rows([...errors, ...warnings])} />{:else if !unread.length}<p>Nothing to fix.</p>{/if}
      {#if built?.good.length}<h4>Good</h4><p>{built.good.join(". ")}.</p>{/if}
      {#if notes.length}<details><summary>{count(notes.length, "minor note")}</summary><Todo {desk} rows={rows(notes)} /></details>{/if}
      {#if read}<details><summary>Text an application form sees</summary><pre>{read.text}</pre></details>{/if}
    </Fold>
    {#if fit?.degree.said || qualify.length}
      {@const count = fit && ["other", "none"].includes(fit.degree.fits ?? "") ? 1 : 0}
      <Fold {desk} name="Degree and eligibility" {count} open={count > 0 || qualify.length > 0}>
        {#if fit?.degree.said}<p>{fit.degree.said}</p>{/if}
        {#if qualify.length}<ul>{#each qualify as text (text)}<li>{text}</li>{/each}</ul>{/if}
      </Fold>
    {/if}
    {#if listed}
      <Fold {desk} name="One recruiter's list">
        <p><a href={listed.url} target="_blank" rel="noreferrer">{listed.role}, {listed.date}</a></p>
        <Piles {desk} lines={listed.lines} />
      </Fold>
    {/if}
    {#if fit?.involves}
      <Fold {desk} name="What the work involves">
        <p>{fit.involves.jobs.join(", ")}{#if fit.involves.school}<br />{fit.involves.school}{/if}</p>
        <ul>{#each fit.involves.tasks as task (task)}<li>{task}</li>{/each}</ul>
        <p class="small">This page includes information from the <a href="https://www.onetcenter.org/database.html" target="_blank" rel="noreferrer">O*NET 31.1 Database</a> by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), used under the <a href="https://www.onetcenter.org/license_db.html" target="_blank" rel="noreferrer">CC BY 4.0</a> license. O*NET® is a trademark of USDOL/ETA. Kaleb Kim has modified it: the occupations are matched to the role by title and only the main tasks are shown. USDOL/ETA has not approved, endorsed, or tested these modifications.</p>
      </Fold>
    {/if}
  </div>
  {#if against?.kind === "counted"}
    {#if start.tracks && !alone}<button type="button" class="button" onclick={() => against.kind === "counted" && seekJobs(against.name)}>Find jobs like this</button>
    {:else}<a href="https://intern.kalebkim.dev/#role={fit?.search}" target="_blank" rel="noreferrer">Open internships like this</a>{/if}
  {/if}
</div>

<style>
  .review {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    padding: 18px 20px 48px;
    container-type: inline-size;
  }
  .review > :is(.button, a) {
    justify-self: start;
    padding-block: 4px;
  }
  header,
  .acts {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  header > div {
    flex: 1;
    min-width: 0;
  }
  .acts {
    flex-wrap: wrap;
    gap: 8px;
  }
  .scores {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 24px;
  }
  h2 {
    margin: 0;
    font-size: inherit;
    font-weight: inherit;
  }
  h3 {
    margin: 0 0 4px;
    font-size: calc(var(--fs-control) + 2px);
    font-weight: 600;
  }
  h4 {
    margin: 6px 0 0;
    font-size: inherit;
    font-weight: 600;
  }
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  section > p,
  header p {
    color: var(--muted);
  }
  p > a {
    display: inline-block;
    padding-block: 3px;
  }
  .small {
    color: var(--subtle);
    font-size: var(--fs-label);
  }
  .small > a {
    display: inline;
    padding: 0;
  }
  ul {
    display: grid;
    gap: 4px;
    margin: 0;
    padding-left: 18px;
    color: var(--muted);
  }
  .unread {
    color: var(--warning);
  }
  details > summary {
    min-height: 28px;
    font-size: var(--fs-control);
  }
  pre {
    max-height: 340px;
    margin: 4px 0 0;
    padding: 14px 16px;
    overflow: auto;
    border-radius: var(--r-card);
    background: color-mix(in srgb, var(--ink) 4.5%, transparent);
    font-size: 12px;
    line-height: 1.5;
    white-space: pre-wrap;
  }
</style>
