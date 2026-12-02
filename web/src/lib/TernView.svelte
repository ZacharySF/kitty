<script lang="ts">
  import { onMount } from "svelte";
  import { Button, Panel } from "@nunera/bracket";
  import { api } from "./api";
  import TernPanes from "./TernPanes.svelte";
  import { ternPluginState, type TernPluginStatus, type TernStatus } from "./terminal";

  /**
   * Stencil Tern beside herdr (docs/terminal-dock-design.md, Tern). A truthful status
   * panel, never a terminal: Tern's web client needs WebGPU, which rika!'s desktop web
   * view lacks, so the terminal itself opens in Tern's own window on rika!'s daemon.
   * Reading the status never starts Tern.
   */
  const POLL_MS = 3000;
  let status = $state<TernStatus | null>(null);
  let error = $state("");
  let busy = $state(false);
  let path = $state("");
  let editedPath = false;
  /** A broken saved path opens the executable section; it stays open until closed. */
  let showPath = $state(false);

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
    const windowsLabel = (count: number) => (count ? `${count} Tern window${count === 1 ? "" : "s"} open` : "No Tern window open");

  /** The rika! plugin for Tern (platform design Q1). Reading it runs `tern plugin`, so it is read
   *  once per detected Tern and after each action, not on every status poll. */
  let plugin = $state<TernPluginStatus | null>(null);
  let pluginError = $state("");
  let pluginBusy = $state(false);
  let pluginFor: string | null = null;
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

<section class="tern" aria-label="Stencil Tern">
  <header>
    <h1>Tern</h1>
    {#if status?.installed}
      <Button intent="primary" size="sm" disabled={busy} onclick={() => act("open")}>Open in Tern</Button>
    {/if}
  </header>

  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if !status}
    {#if !error}<p class="muted" role="status">Looking for Tern…</p>{/if}
  {:else if !status.installed}
    <Panel title={status.problem ? "Tern cannot be used" : "Tern is not installed"}>
      {#if status.problem}<p class="error" role="alert">{status.problem}</p>{/if}
      <p>rika! never bundles Tern: it is Stencil's closed-beta app and needs your own installation and Stencil account.
        Install it from <a href={status.install_url} target="_blank" rel="noopener noreferrer">stencil.so/tern</a>,
        then choose Check again. herdr stays rika!'s built-in terminal.</p>
      <Button size="sm" disabled={busy} onclick={load}>Check again</Button>
    </Panel>
  {:else}
    <div class="row" role="status" aria-label="Tern state">
      <span>Tern {status.version} · {status.source === "settings" ? "From settings" : "On PATH"} <code>{status.path}</code>
        · Session {status.running ? "running" : "not running"} · {windowsLabel(status.windows)}</span>
      {#if !status.running}
        <Button size="sm" disabled={busy} title={`Starts rika!'s Tern session in ${status.workspace} without a window`}
          onclick={() => act("start")}>Start session</Button>
      {/if}
    </div>
    {#if status.running}<p class="muted"><code>TERN_DAEMON_SOCKET={status.socket} tern ls</code></p>{/if}
    <TernPanes tern={status} onstatus={adopt} />
    <div class="row">
      <span>rika! plugin ·
        {#if plugin}
          {@const shown = ternPluginState(plugin)}
          <span role="status" data-plugin-state={shown.action ?? (plugin.installed ? "installed" : "unavailable")}>{shown.label}{plugin.installed && plugin.tern_status ? ` · Tern reports: ${plugin.tern_status}` : ""}</span>
        {:else if !pluginError}
          <span class="muted" role="status">Checking…</span>
        {/if}
      </span>
      {#if plugin}
        {@const shown = ternPluginState(plugin)}
        {#if shown.action}
          <Button intent="primary" size="sm" disabled={pluginBusy} onclick={() => pluginAct("install")}
            title="Adds rika! Inbox commands and block to your Tern. The first time, Tern asks to pair: approve its code in rika!'s bar or Settings → Connected apps.">
            {shown.action === "update" ? "Update" : "Install"}</Button>
        {/if}
        {#if plugin.installed}
          <Button size="sm" variant="ghost" disabled={pluginBusy} onclick={() => pluginAct("remove")}>Remove</Button>
        {/if}
      {/if}
    </div>
    {#if pluginError}<p class="error" role="alert">{pluginError}</p>{/if}
    {#if plugin && ternPluginState(plugin).problem}<p class="error" role="alert">{ternPluginState(plugin).problem}</p>{/if}
  {/if}

  {#if status}
    <details bind:open={showPath}>
      <summary>Tern executable</summary>
      <label class="path">Tern executable path
        <input type="text" spellcheck="false" placeholder="/home/you/.local/bin/tern" bind:value={path} oninput={() => { editedPath = true; }} />
      </label>
      <div class="actions">
        <Button size="sm" disabled={busy || !path.trim()} onclick={() => act("settings", { path: path.trim() })}>Save path</Button>
        <Button size="sm" variant="ghost" disabled={busy || !status.override} onclick={() => { path = ""; void act("settings", { path: "" }); }}>Use tern on PATH</Button>
      </div>
    </details>
  {/if}
</section>

<style>
  .tern { display: flex; flex-direction: column; gap: .8rem; min-width: 0; max-width: 960px; margin: 0 auto; }
  header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1rem; }
  h1 { margin: 0; font-size: 1.6rem; }
  .actions { display: flex; align-items: center; gap: .65rem; flex-wrap: wrap; }
  .row { display: flex; align-items: center; gap: .65rem; flex-wrap: wrap; font-size: .9rem; }
  .row > span:first-child { margin-right: auto; min-width: 0; }
  .muted { color: var(--muted); font-size: .85rem; line-height: 1.5; margin: 0; }
  .error { color: var(--br-danger, var(--danger, #e5484d)); margin: 0; }
  details { padding: .8rem; border: 1px solid var(--border); border-radius: .5rem; display: grid; gap: .6rem; }
  summary { cursor: pointer; }
  .path { display: grid; gap: .35rem; font-size: .85rem; }
  .path input { font: 13px var(--font-ui); padding: .45rem .6rem; }
  code { overflow-wrap: anywhere; }
</style>
