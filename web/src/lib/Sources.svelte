<script lang="ts">
  import { onMount } from "svelte";
  import { api, type Discovery, type Source } from "./api";
  import EmptyState from "./EmptyState.svelte";
  import Loader from "./Loader.svelte";
  import PageActions from "./PageActions.svelte";
  import { runSources } from "./jobs/run";
  import Companies from "./jobs/Companies.svelte";
  import { lastRun } from "./jobs/sources";
  import { usePageMenu } from "./workspaceContext.svelte";

  let { demo = false }: { demo?: boolean } = $props();
  type JobSource = Source & {
    configured: boolean;
    runnable: boolean;
    /** A paid source's hard maximum for one run (instagram_stories reads story frames). */
    paid: { model: string; max_usd: number } | null;
  };
  let sources = $state<JobSource[]>([]);
  let discovery = $state<Discovery | null>(null);
  let loading = $state(true);
  let error = $state("");
  let message = $state("");
  /** What runs now: a source's name, or "all". */
  let running = $state<string | null>(null);
  let saving = $state(false);
  let companies = $state(false);
  let gone = false;
  const busy = $derived(!!running || !!discovery?.running);

  async function refresh() {
    error = "";
    try {
      const data = await api<{ sources: JobSource[]; discovery: Discovery }>("/sources");
      sources = data.sources;
      discovery = data.discovery;
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      loading = false;
    }
  }
  /** Runs every free source that is on, or one; a paid one asks first, naming its most. */
  async function run(source?: JobSource) {
    if (busy || demo || (source && (!source.runnable || !source.enabled))) return;
    const paid = source?.paid;
    if (paid && !window.confirm(paid.max_usd > 0
      ? `Run ${source.name}? It reads story frames with ${paid.model} for at most $${paid.max_usd.toFixed(2)}, as your burner account.`
      : `Run ${source.name}? It reads story frames with ${paid.model} through omp, free of charge, as your burner account.`)) return;
    running = source?.name ?? "all";
    error = message = "";
    try {
      const done = await runSources(() => gone, source?.name, paid?.max_usd);
      if (done === null) return;
      await refresh();
      message = done;
    } catch (cause) {
      if (!gone) error = (cause as Error).message;
    } finally {
      running = null;
    }
  }
  async function toggle(source: JobSource) {
    if (!source.configured || saving) return;
    saving = true;
    error = "";
    try {
      await api(`/sources/${encodeURIComponent(source.name)}/toggle`, { confirm: true, enabled: !source.enabled });
      await refresh();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      saving = false;
    }
  }
  usePageMenu(() => [{ label: "Look for companies…", onselect: () => (companies = true) }]);
  onMount(() => {
    void refresh();
    return () => (gone = true);
  });
</script>

<PageActions>
  <button type="button" class="button primary" disabled={demo || busy || !sources.some((source) => source.enabled && source.runnable)}
    title={demo ? "The demo stays off the network" : "Free sources only"} onclick={() => run()}>{running === "all" || (discovery?.running && !running) ? "Running…" : "Run all"}</button>
</PageActions>

<div class="sources" data-fills-window>
  <div class="scroll">
    <section aria-label="Job sources">
      {#if error || discovery?.error}<p class="error-banner" role="alert">{error || discovery?.error}</p>{:else if message}<p role="status">{message}</p>{/if}
      {#if loading}<Loader label="Loading sources…" />
      {:else if !sources.length}<EmptyState title="No job sources yet" />
      {:else}
        <ul>
          {#each sources as source (source.name)}
            <li class="slab" class:off={!source.enabled}>
              <div>
                <b>{source.name}</b>
                <span class:failed={source.enabled && !!source.error} title={source.error}>{running === source.name ? "Running…" : source.runnable || source.last_run ? lastRun(source) : source.name === "manual" ? "Jobs you add yourself" : "Not run from here"}</span>
              </div>
              {#if source.runnable && source.enabled && !demo}<button type="button" class="button run" disabled={busy} onclick={() => run(source)}>Run{source.paid?.max_usd ? `, $${source.paid.max_usd.toFixed(2)} at most` : ""}</button>{/if}
              <button type="button" class="switch" role="switch" aria-checked={source.enabled} aria-label={`Use ${source.name}`} disabled={saving || !source.configured} onclick={() => toggle(source)}><i></i></button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
  {#if companies}<Companies {demo} onclose={() => (companies = false)} />{/if}
</div>

<style>
  .sources {
    position: relative;
    display: flex;
  }
  .scroll {
    flex: 1;
    min-width: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }
  section {
    max-width: 760px;
    margin: 0 auto;
    padding: 30px 30px 60px;
  }
  section > p {
    margin: 0 0 16px;
  }
  ul {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: 62px;
    padding: 10px 20px;
  }
  div {
    flex: 1;
    min-width: 0;
  }
  b,
  li span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  b {
    font: 600 15px / 1.35 var(--font-ui);
  }
  .off b {
    color: var(--muted);
  }
  li span {
    color: var(--muted);
    font-size: 13.5px;
  }
  li .failed {
    color: var(--warning);
  }
  .run {
    opacity: 0;
  }
  li:is(:hover, :focus-within) .run {
    opacity: 1;
  }
  .switch {
    position: relative;
    flex: none;
    width: 38px;
    height: 22px;
    padding: 0;
    border-radius: min(11px, var(--r-card));
    background: color-mix(in srgb, var(--ink) 16%, transparent);
    transition: background-color var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  /* A target taller than the switch itself. */
  .switch::after {
    content: "";
    position: absolute;
    inset: -8px -6px;
  }
  .switch i {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 16px;
    height: 16px;
    border-radius: min(8px, var(--r-card));
    background: var(--solid-raised);
    transition: transform var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  .switch[aria-checked="true"] {
    background: var(--accent);
  }
  .switch[aria-checked="true"] i {
    transform: translateX(16px);
    background: var(--on-accent);
  }
  @media (max-width: 760px) {
    section {
      padding: 14px 14px 40px;
    }
  }
  @media (hover: none) {
    .run {
      opacity: 1;
    }
  }
</style>
