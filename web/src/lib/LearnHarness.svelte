<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import EmptyState from "./EmptyState.svelte";
  import Icon from "./Icon.svelte";
  import Loader from "./Loader.svelte";
  import PageActions from "./PageActions.svelte";
  import { usePageMenu } from "./workspaceContext.svelte";

  // Fixed cross-origin application, not a URL supplied by settings or user data.
  const url = "http://127.0.0.1:3210";
  let available = $state(false);
  let working = $state<"checking" | "starting" | null>("checking");
  let error = $state("");
  let generation = $state(0);
  let details = $state(false);
  usePageMenu(() => [{ label: "About LearnHarness", onselect: () => (details = true) }]);

  async function check(start = false) {
    working = start ? "starting" : "checking";
    error = "";
    try {
      const state = await api<{ available: boolean }>(start ? "/extensions/learnharness/start" : "/extensions/learnharness", start ? {} : undefined);
      available = state.available;
      generation += 1;
    } catch (cause) {
      available = false;
      error = cause instanceof Error ? cause.message : "Could not check the local service.";
    } finally {
      working = null;
    }
  }
  onMount(() => { void check(); });
</script>

<PageActions>
  {#if available}
    <button type="button" class="icon-button" aria-label="Reconnect" title="Reconnect" disabled={working !== null} onclick={() => check()}><Icon name="refresh" size={16} /></button>
    <a class="icon-button" href={url} target="_blank" rel="noopener noreferrer" aria-label="Open in a new tab" title="Open in a new tab"><Icon name="external" size={16} /></a>
  {/if}
</PageActions>

<section class="learnharness" data-fills-window aria-label="LearnHarness">
  {#if available}
    {#key generation}
      <iframe title="LearnHarness" src={url} referrerpolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-forms allow-downloads"
        onerror={() => { available = false; }}></iframe>
    {/key}
  {:else if working}
    <Loader kind="view" label={working === "starting" ? "Starting LearnHarness…" : "Checking LearnHarness…"} />
  {:else}
    <EmptyState title="LearnHarness isn't running">
      {#if error}<p class="problem" role="alert">{error}</p>{:else}<p>A separate app for guided lessons, on this computer.</p>{/if}
      {#snippet actions()}<button type="button" class="button primary" onclick={() => check(true)}>Start</button>{/snippet}
    </EmptyState>
  {/if}
</section>

{#if details}
  <dialog class="workspace-dialog about" aria-labelledby="learnharness-about" {@attach (node: HTMLDialogElement) => node.showModal()}
    onclose={() => (details = false)} onclick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    <header>
      <h2 id="learnharness-about">About LearnHarness</h2>
      <button type="button" class="icon-button" aria-label="Close" onclick={(event) => event.currentTarget.closest("dialog")?.close()}><Icon name="close" size={15} /></button>
    </header>
    <dl>
      <dt>Models</dt><dd>Connect your own provider in its settings. Sign in from a new tab; requests may cost money and send it your lessons.</dd>
      <dt>Data</dt><dd>Its records and keys stay in this workspace's <code>data/learnharness</code>. rika! sends it nothing of yours.</dd>
      <dt>From source</dt><dd><code>uv run python desktop/package_learnharness.py</code> builds it; <code>./scripts/learnharness.sh setup</code>, then <code>start</code>, runs your own copy.</dd>
      <dt>Licence</dt><dd>Version 0.3.8, AGPL-3.0-only. The desktop app includes the licence, the source and our dependency patch. <a href="https://github.com/amosblomqvist/learnharness" target="_blank" rel="noopener noreferrer">Source</a></dd>
    </dl>
  </dialog>
{/if}

<style>
  .learnharness {
    display: grid;
    place-items: center;
    /* Inside the pane's hairline, which a frame would cover. */
    margin: 0 1px 1px;
    overflow: hidden;
    border-radius: 0 0 var(--r-panel) var(--r-panel);
  }
  iframe {
    width: 100%;
    height: 100%;
    border: 0;
    background: #111;
  }
  .problem {
    color: var(--error);
    overflow-wrap: anywhere;
  }
  .about {
    width: min(600px, calc(100vw - 32px));
  }
  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 14px 20px;
    margin: 0;
    font-size: var(--fs-control);
    line-height: 1.5;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
  }
  code {
    font-size: 12px;
    overflow-wrap: anywhere;
  }
</style>
