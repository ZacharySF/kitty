<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import EmptyState from "./EmptyState.svelte";
  import Loader from "./Loader.svelte";
  import PageActions from "./PageActions.svelte";
  import TernPanes from "./TernPanes.svelte";
  import { ternPluginState, type TernPluginStatus, type TernStatus } from "./terminal";
  import { usePageMenu } from "./workspaceContext.svelte";

  /**
   * Stencil Tern beside herdr: whether it is here, rika!'s session in it, its panes and rika!'s plugin, a row each.
   * Never a terminal: Tern's web client needs WebGPU, which rika!'s desktop web view lacks, so the terminal itself
   * opens in Tern's own window on rika!'s daemon. Reading the status never starts Tern.
   */
  const POLL_MS = 3000;
  let status = $state<TernStatus | null>(null);
  let error = $state("");
  let busy = $state(false);
  let copied = $state(false);
  let path = $state("");
  let editedPath = false;
  /** The executable's own row, from the ⋯ menu; a broken saved path opens it. */
  let showPath = $state(false);
  usePageMenu(() => status ? [{ label: "Tern executable…", onselect: () => (showPath = true) }] : []);

  function adopt(next: TernStatus) {
    status = next;
    if (!editedPath) path = next.override ?? "";
    if (!next.installed && next.override) showPath = true;
  }
  async function load() {
    try {
      adopt(await api<TernStatus>("/terminal/tern"));
      if (!busy) error = "";
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  async function act(action: "open" | "start" | "settings", body: object = {}) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      if (action === "settings") editedPath = false;
      adopt(await api<TernStatus>(`/terminal/tern/${action}`, body));
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  async function savePath(next: string) {
    await act("settings", { path: next });
    if (!error && status?.installed) showPath = false;
  }
  /** What a script reaches rika!'s session with. */
  async function copyCommand(socket: string) {
    try {
      await navigator.clipboard.writeText(`TERN_DAEMON_SOCKET=${socket} tern ls`);
      copied = true;
      setTimeout(() => (copied = false), 1600);
    } catch { error = `Could not copy. The socket is ${socket}`; }
  }
  const session = (tern: TernStatus) => !tern.running ? "Not running" : tern.windows ? `${tern.windows} ${tern.windows === 1 ? "window" : "windows"} open` : "Running, no window open";

  /** rika!'s plugin for Tern. Reading it runs `tern plugin`, so it is read once per detected Tern and after each
   *  action, not on every status poll. */
  let plugin = $state<TernPluginStatus | null>(null);
  let pluginError = $state("");
  let pluginBusy = $state(false);
  let pluginFor: string | null = null;
  const shown = $derived(plugin ? ternPluginState(plugin) : null);
  async function pluginAct(action: "install" | "remove" | null) {
    pluginBusy = true;
    pluginError = "";
    try {
      plugin = await api<TernPluginStatus>(action ? `/terminal/tern/plugin/${action}` : "/terminal/tern/plugin", action ? {} : undefined);
    } catch (cause) {
      pluginError = (cause as Error).message;
    } finally {
      pluginBusy = false;
    }
  }
  $effect(() => {
    const found = status?.installed ? status.path : null;
    if (found && found !== pluginFor) {
      pluginFor = found;
      void pluginAct(null);
    }
  });

  onMount(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden && !busy) void load(); }, POLL_MS);
    return () => window.clearInterval(timer);
  });
</script>

<PageActions>
  {#if status?.installed}<button type="button" class="button primary" disabled={busy} onclick={() => act("open")}>Open in Tern</button>{/if}
</PageActions>

<section class="tern page-fill" data-fills-window aria-label="Stencil Tern">
  {#if error}<p class="problem" role="alert">{error}</p>{/if}
  {#if status && (showPath || status.installed)}
    <div class="page-scroll">
      <ul class="row-list" aria-label="Tern">
        {#if status.installed}
          <li>
            <strong>Tern</strong>
            <span class="detail" title={status.path}><span>{status.version}</span> {status.path}</span>
          </li>
          <li>
            <strong>Session</strong>
            <span class="detail" role="status" aria-label="Session">{session(status)}</span>
            {#if status.running}<button type="button" class="button" title="The command a script reaches this session with" onclick={() => copyCommand(status!.socket)}>{copied ? "Copied" : "Copy command"}</button>
            {:else}<button type="button" class="button" disabled={busy} title={`Starts in ${status.workspace}, without a window`} onclick={() => act("start")}>Start</button>{/if}
          </li>
          <li>
            <strong>rika! plugin</strong>
            {#if plugin && shown}
              <span class="detail" role="status" data-plugin-state={shown.action ?? (plugin.installed ? "installed" : "unavailable")}>{shown.label}{#if shown.problem}<em role="alert">{shown.problem}</em>{/if}{#if pluginError}<em role="alert">{pluginError}</em>{/if}</span>
              {#if plugin.installed}<button type="button" class="button" disabled={pluginBusy} onclick={() => pluginAct("remove")}>Remove</button>{/if}
              {#if shown.action}<button type="button" class="button" disabled={pluginBusy} onclick={() => pluginAct("install")}
                title="The first time, Tern asks to pair: approve its code when rika! shows it">{shown.action === "update" ? "Update" : "Install"}</button>{/if}
            {:else}<span class="detail">{#if pluginError}<em role="alert">{pluginError}</em>{:else}Checking…{/if}</span>{/if}
          </li>
        {/if}
        {#if showPath}
          <li>
            <form onsubmit={(event) => { event.preventDefault(); void savePath(path.trim()); }}>
              <label for="tern-path">Executable</label>
              <input id="tern-path" type="text" spellcheck="false" placeholder="/home/you/.local/bin/tern" bind:value={path} oninput={() => { editedPath = true; }} />
              <button class="button" disabled={busy || !path.trim()}>Save</button>
              <button type="button" class="button" disabled={busy} onclick={() => { path = ""; if (status?.override) void savePath(""); else showPath = false; }}>{status.override ? "Use tern on PATH" : "Cancel"}</button>
            </form>
          </li>
        {/if}
      </ul>
      {#if status.installed}<TernPanes tern={status} onstatus={adopt} />
      {:else}{@render missing(status)}{/if}
    </div>
  {:else if status}
    <div class="centre">{@render missing(status)}</div>
  {:else if !error}
    <div class="centre"><Loader kind="view" label="Looking for Tern…" /></div>
  {/if}
</section>

{#snippet missing(tern: TernStatus)}
  <EmptyState title={tern.problem ? "Tern cannot be used" : "Tern is not installed"}>
    {#if tern.problem}<p role="alert">{tern.problem}</p>{:else}<p>A separate terminal app that needs a Stencil account.</p>{/if}
    {#snippet actions()}<a class="button primary" href={tern.install_url} target="_blank" rel="noopener noreferrer">Get Tern</a>{/snippet}
  </EmptyState>
{/snippet}

<style>
  li strong {
    flex: none;
    width: 132px;
    font: 500 var(--fs-control) / 1.4 var(--font-ui);
  }
  .detail {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--subtle);
    font-size: var(--fs-control);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .detail > span {
    margin-right: 10px;
    color: var(--muted);
  }
  .detail em {
    display: block;
    color: var(--error);
    font-style: normal;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .button {
    flex: none;
  }
  form {
    display: flex;
    align-items: center;
    flex: 1;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }
  label {
    flex: none;
    width: 136px;
    font: 500 var(--fs-control) / 1.4 var(--font-ui);
  }
  input {
    flex: 1;
    min-width: 0;
  }
  .problem {
    flex: none;
    max-width: none;
    margin: 0;
    padding: 10px var(--page-x);
    border-bottom: 1px solid var(--hairline);
    color: var(--error);
    font-size: var(--fs-control);
  }
  .centre {
    display: grid;
    flex: 1;
    place-items: center;
  }
  @media (max-width: 760px) {
    .page-fill {
      --page-x: 14px;
    }
    li strong {
      width: 84px;
    }
    label,
    input {
      flex: 1 0 100%;
    }
  }
</style>
