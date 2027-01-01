<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { api, type Bootstrap, type Job } from "../api";
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import Loader from "../Loader.svelte";
  import PageActions from "../PageActions.svelte";
  import Select from "../ui/Select.svelte";
  import Tile from "../ui/Tile.svelte";
  import UndoBar from "../UndoBar.svelte";
  import type { View } from "../workspace";
  import { usePageList, usePageMenu, useWorkspaceContext } from "../workspaceContext.svelte";
  import FilterPanel from "./Filters.svelte";
  import { ANY, chips, query as filterQuery, stated, type Filters } from "./filters";
  import { seekJobs, sought } from "./handoff.svelte";
  import OpenJob from "./OpenJob.svelte";
  import RankDialog from "./RankDialog.svelte";
  import { CHECK_LIMIT, checkPostings, runSources } from "./run";
  import { due, dueSoon } from "./words";

  /** Jobs, first step: go through what came in and say Apply or Skip to each. */
  let { workspace, initialJobId = null, onchange, onadd, onview }: {
    workspace: Bootstrap | null;
    initialJobId?: number | null;
    onchange: () => Promise<void>;
    onadd: () => void;
    onview: (view: View) => void;
  } = $props();
  const pane = useWorkspaceContext();
  const phone = new MediaQuery("max-width: 760px");
  usePageList(() => phone.current ? null : { label: "jobs" });
  const demo = $derived(workspace?.demo ?? true);
  const PAGE = 60;
  type Show = "new" | "saved" | "skipped" | "all";
  const VIEWS: Record<Show, { view: string; state?: string }> = { new: { view: "inbox" }, saved: { view: "favorites" }, skipped: { view: "jobs", state: "skipped" }, all: { view: "jobs" } };
  const NOTHING: Record<Show, string> = { new: "Nothing new", saved: "No saved jobs yet", skipped: "Nothing skipped", all: "No jobs yet" };

  let jobs = $state<Job[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let error = $state("");
  // svelte-ignore state_referenced_locally
  let show = $state<Show>(initialJobId === null ? "new" : "all");
  let search = $state("");
  /** The filters and the order stay as they were left, on this computer. */
  const KEPT = "kitty.jobs.filters";
  function kept(): { filters: Filters; order: string } {
    try {
      const { filters, order } = JSON.parse(localStorage.getItem(KEPT) ?? "{}");
      return { filters: { ...ANY, ...filters }, order: order ?? "best" };
    } catch {
      return { filters: { ...ANY }, order: "best" };
    }
  }
  const before = kept();
  let filters = $state.raw<Filters>(before.filters);
  let order = $state(before.order);
  // svelte-ignore state_referenced_locally
  let open = $state<number | null>(initialJobId);
  /** What was asked to be shown: first in the list until he looks for something else. */
  let first: number[] = [];
  let busy = $state(false);
  /** The last Apply or Skip, while it can be taken back. */
  let last = $state<{ job: Job; at: number; words: string; gone: boolean; list: number } | null>(null);
  let working = $state("");
  let rank = $state<RankDialog>();
  let list = $state<HTMLElement>();
  let field = $state<HTMLInputElement>();
  let request = 0;
  /** Goes up with every list loaded anew: a place in an older one means nothing in it. */
  let lists = 0;
  let gone = false;
  let typing: ReturnType<typeof setTimeout> | undefined;
  let lastTimer: ReturnType<typeof setTimeout> | undefined;
  let workingTimer: ReturnType<typeof setTimeout> | undefined;
  const tracks = $derived(workspace?.tracks ?? []);
  const on = $derived(chips(filters, tracks));
  const filtered = $derived(!!search || on.length > 0);
  const base = $derived({ view: VIEWS[show].view, state: VIEWS[show].state ?? "", search });

  function query(offset: number) {
    return new URLSearchParams({ ...base, ...filterQuery(filters, show === "new"), order, offset: String(offset), limit: String(PAGE), ...(first.length ? { first: first.join() } : {}) });
  }
  async function load(more = false) {
    if (more && (loading || jobs.length >= total)) return;
    const version = ++request;
    if (!more) lists += 1;
    loading = true;
    error = "";
    try {
      const result = await api<{ jobs: Job[]; total: number }>(`/jobs?${query(more ? jobs.length : 0)}`);
      if (version !== request) return;
      const known = new Set(more ? jobs.map((job) => job.id) : []);
      jobs = more ? [...jobs, ...result.jobs.filter((job) => !known.has(job.id))] : result.jobs;
      total = result.total;
      if (!more && !phone.current && (open === null || !(jobs.some((job) => job.id === open) || open === initialJobId || first.includes(open)))) open = jobs[0]?.id ?? null;
    } catch (cause) {
      if (version === request) error = (cause as Error).message;
    } finally {
      if (version === request) loading = false;
    }
  }
  function reload() {
    clearTimeout(typing);
    first = [];
    if (phone.current) open = null;
    list?.scrollTo({ top: 0 });
    return load();
  }
  function narrow(next: Filters) {
    filters = next;
    try { localStorage.setItem(KEPT, JSON.stringify({ filters, order })); } catch { /* They last until the window closes. */ }
    return reload();
  }
  function clear() {
    search = "";
    return narrow({ ...ANY });
  }
  function select(id: number) {
    open = id;
    void tick().then(() => list?.querySelector(`[data-job-id="${id}"]`)?.scrollIntoView({ block: "nearest" }));
  }
  function step(by: number) {
    const at = jobs.findIndex((job) => job.id === open);
    const next = jobs[Math.max(0, Math.min(jobs.length - 1, at + by))];
    if (next) select(next.id);
    if (at + by > jobs.length - 10) void load(true);
  }

  /** Apply or Skip: the job leaves for its step, the next one opens, and one line can take it back. */
  async function decide(job: Job, to: "queued" | "skipped") {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await api("/jobs/bulk", { ids: [job.id], action: "state", value: to });
      const at = jobs.findIndex((item) => item.id === job.id);
      const leaves = at >= 0 && (show === "new" || (show === "skipped" && to === "queued"));
      last = { job, at, words: to === "queued" ? "Added to Apply" : "Skipped", gone: leaves, list: lists };
      clearTimeout(lastTimer);
      lastTimer = setTimeout(() => (last = null), 8000);
      if (leaves) {
        jobs.splice(at, 1);
        total -= 1;
      } else if (at >= 0) jobs[at].queue_state = to;
      const next = jobs[leaves ? Math.min(at, jobs.length - 1) : at + 1] ?? null;
      if (next && (!phone.current || at >= 0)) select(next.id);
      else if (leaves) open = null;
      if (jobs.length < 10) void load(true);
      await onchange();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  async function undo() {
    if (!last || busy) return;
    const { job, at, gone: left, list: from } = last;
    busy = true;
    last = null;
    try {
      await api("/jobs/bulk", { ids: [job.id], action: "state", value: job.queue_state });
      if (from !== lists) await load();
      else if (left) {
        jobs.splice(at, 0, job);
        total += 1;
      } else if (at >= 0) jobs[at].queue_state = job.queue_state;
      if (from === lists || jobs.some((item) => item.id === job.id)) {
        open = null;
        await tick();
        select(job.id);
      }
      await onchange();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  async function save(job: Job) {
    try {
      await api("/jobs/bulk", { ids: [job.id], action: "favorite", value: !job.favorite });
      const mine = jobs.find((item) => item.id === job.id);
      if (mine) mine.favorite = !job.favorite;
    } catch (cause) {
      error = (cause as Error).message;
    }
  }

  /** What runs in the background stands on the header's button: first what it does, then for a moment what it found. */
  async function background(words: string, work: () => Promise<string | null>) {
    if (working) return;
    clearTimeout(workingTimer);
    working = words;
    error = "";
    try {
      const done = await work();
      if (done === null) return;
      working = done.replace(/[.;].*$/s, "");
      await load();
      await onchange();
      workingTimer = setTimeout(() => (working = ""), 6000);
    } catch (cause) {
      working = "";
      if (!gone) error = (cause as Error).message;
    }
  }
  const findJobs = () => background("Looking…", () => runSources(() => gone));
  usePageMenu(() => [
    { label: "Add a job…", icon: "plus", onselect: onadd },
    { label: "Rank with AI…", onselect: () => rank?.show() },
    { label: "Check if still open", disabled: demo || !!working || !jobs.length, onselect: () => void background("Checking…", () => checkPostings(jobs.slice(0, CHECK_LIMIT).map((job) => job.id), () => gone)) },
  ]);

  let detail = $state<{ act: (key: string) => boolean }>();
  export function handleKey(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    if (!pane.active || event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]") || target?.closest("[popover], input, textarea")) return false;
    const by = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[event.key];
    if (by) step(by);
    else if (event.key === "/") field?.focus();
    else if (event.key === "Escape" && phone.current && open !== null) open = null;
    else if (!detail?.act(event.key)) return false;
    event.preventDefault();
    return true;
  }
  $effect(() => {
    const asked = sought.now;
    if (!pane.active || !asked) return;
    sought.now = null;
    search = asked.search;
    filters = asked.filters ?? { ...ANY };
    // Another page's search goes over everything; an alert shows what is new to it.
    show = asked.filters ? "new" : "all";
    if (asked.filters) order = "newest";
    untrack(() => {
      if (!asked.ids) return void reload();
      first = asked.ids;
      open = phone.current ? null : first[0];
      void load();
    });
  });
  onMount(() => {
    void load();
    return () => {
      gone = true;
      request += 1;
      for (const timer of [typing, lastTimer, workingTimer]) clearTimeout(timer);
    };
  });
</script>

<PageActions>
  <button type="button" class="button" disabled={!!working} aria-live="polite" onclick={findJobs}><Icon name="refresh" size={15} />{working || "Find new jobs"}</button>
</PageActions>

<div class="find" class:opened={open !== null} data-fills-window>
  <section class="list" aria-label="Jobs">
    <form role="search" onsubmit={(event) => {
      event.preventDefault();
      void reload();
    }}>
      <label class="search-field"><Icon name="search" size={16} /><input bind:this={field} bind:value={search} type="search" placeholder="Search" aria-label="Search jobs" title={'Every word counts, in a title, company, place or skill. "In quotes" stands together, -senior is left out.'} oninput={() => {
        clearTimeout(typing);
        typing = setTimeout(() => void reload(), 180);
      }} onkeydown={(event) => {
        if (event.key !== "ArrowDown") return;
        event.preventDefault();
        field?.blur();
        step(open === null ? 1 : 0);
      }} /></label>
      <Select label="Show" kind="list" bind:value={show} onchange={reload} options={[{ value: "new", label: "New" }, { value: "saved", label: "Saved" }, { value: "skipped", label: "Skipped" }, { value: "all", label: "All" }]} />
      <FilterPanel bind:order {filters} fresh={show === "new"} {base} {search} {tracks} onfilter={narrow} onorder={() => void narrow(filters)} onalert={(alert) => seekJobs(alert.search, alert.filters)} />
    </form>
    {#if on.length}
      <div class="on" role="group" aria-label="Filters that are on">
        {#each on as { text, without } (text)}<button type="button" aria-label="Remove {text}" onclick={() => void narrow(without)}>{text}<Icon name="close" size={12} /></button>{/each}
        {#if !loading}<span role="status">{total.toLocaleString("en-US")} {total === 1 ? "job" : "jobs"}</span>{/if}
      </div>
    {/if}
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    <div class="rows" role="region" aria-label="Job results" aria-busy={loading} bind:this={list} onscroll={(event) => {
      const node = event.currentTarget;
      if (node.scrollHeight - node.scrollTop - node.clientHeight < 900) void load(true);
    }}>
      {#each jobs as job (job.id)}
        {@const deadline = job.deadline_at ?? job.facts?.deadline}
        {@const facts = job.facts ? stated(job.facts) : []}
        <button type="button" class="row choice" data-job-id={job.id} aria-current={open === job.id ? "true" : undefined} onclick={() => (open = job.id)}>
          <Tile name={job.company} size={40} />
          <span class="text"><b>{job.title}</b><span>{[job.company, job.location || (job.is_remote ? "Remote" : "")].filter(Boolean).join(" · ")}</span>{#if facts.length}<small>{#each facts as fact (fact)}<i>{fact}</i>{/each}</small>{/if}</span>
          {#if deadline}<time class:soon={dueSoon(deadline)}>{due(deadline)}</time>{/if}
        </button>
      {/each}
      {#if loading && !jobs.length}<Loader label="Loading jobs…" />
      {:else if !jobs.length && !error}
        <EmptyState title={filtered ? "No matches" : NOTHING[show]}>
          {#snippet actions()}
            {#if filtered}<button type="button" class="button" onclick={clear}>Clear</button>
            {:else if show === "new" || show === "all"}<button type="button" class="button" disabled={!!working} onclick={findJobs}>Find new jobs</button>{/if}
          {/snippet}
        </EmptyState>
      {/if}
    </div>
  </section>
  <section class="open" aria-label="Open job">
    {#if open !== null}{#key open}<OpenJob bind:this={detail} id={open} {busy} {onview} onback={() => (open = null)} ondecide={decide} onsave={save} />{/key}{/if}
  </section>
  {#if last}<div class="toast"><UndoBar {busy} onundo={undo}><strong>{last.job.title}</strong> {last.words.toLowerCase()}</UndoBar></div>{/if}
</div>
<RankDialog bind:this={rank} {demo} ondone={async () => { await reload(); }} />

<style>
  .find {
    position: relative;
    display: grid;
    grid-template-columns: minmax(320px, 500px) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  .list {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-right: 1px solid var(--hairline);
  }
  .open {
    min-width: 0;
    min-height: 0;
  }
  form {
    --control-h: 36px;
    display: flex;
    flex: none;
    gap: 8px;
    padding: 14px 14px 10px;
  }
  form .search-field,
  form > :global(.select-trigger) {
    border-color: transparent;
    border-radius: min(10px, var(--r-card));
    background: var(--wash);
  }
  form .search-field {
    min-width: 0;
  }
  form > :global(.select-trigger) {
    min-width: 92px;
    font-weight: 500;
  }
  .on {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 0 14px 10px;
  }
  .on button {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 26px;
    padding: 0 9px;
    border-radius: min(13px, var(--r-panel) * 2);
    background: var(--chosen, var(--wash));
    font-size: var(--fs-label);
  }
  .on span {
    margin-left: auto;
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .error-banner {
    margin: 0 14px 10px;
  }
  .rows {
    flex: 1;
    min-height: 0;
    padding: 0 8px 20px;
    overflow: auto;
    overscroll-behavior: contain;
  }
  /* Rows out of sight are not laid out, so thousands scroll as one does. */
  .row {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr) auto;
    align-items: center;
    gap: 0 13px;
    width: 100%;
    min-height: 62px;
    padding: 10px 12px;
    border-radius: min(12px, var(--r-card));
    background: none;
    text-align: left;
    content-visibility: auto;
    contain-intrinsic-size: auto 82px;
  }
  .text {
    min-width: 0;
  }
  .text > * {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .text b {
    font: 600 15px / 1.35 var(--font-ui);
  }
  .text span {
    color: var(--muted);
    font-size: 13.5px;
    line-height: 1.4;
  }
  .text small {
    display: flex;
    gap: 14px;
    margin-top: 3px;
    color: var(--subtle);
    font-size: 12.5px;
    line-height: 1.4;
    /* One line: a fact that does not fit wraps out of sight as a whole. */
    flex-wrap: wrap;
    height: 1.4em;
    overflow: hidden;
  }
  .text i {
    flex: none;
    font-style: normal;
  }
  time {
    color: var(--muted);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  time.soon {
    color: var(--warning);
  }
  @media (max-width: 760px) {
    .find {
      grid-template-columns: minmax(0, 1fr);
    }
    .list {
      border-right: 0;
    }
    .find.opened .list,
    .find:not(.opened) .open {
      display: none;
    }
    /* Clear of Apply and Skip at the foot of the screen. */
    .opened .toast :global(.undo) {
      bottom: 84px;
    }
  }
</style>
