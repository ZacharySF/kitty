<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { api } from "./api";

  /**
   * Settings → Accounts, the Microsoft (Outlook calendar and inbox) and Slack (a reaction
   * becomes a task) rows inside Account's rows. Both are read-only public OAuth clients of
   * the owner's own app: a client ID, never a secret (kitty.web_connect). Connect opens the
   * provider's sign-in in the browser; this page polls with the ticket only it holds.
   */
  type Provider = "microsoft" | "slack";
  type Account = { client_id: string; connected: boolean; account: string | null; last_sync: string | null; error: string | null };
  type State = { demo: boolean; microsoft: Account & { redirect: string }; slack: Account & { reaction: string; manifest: string; redirect: string } };
  const LABEL: Record<Provider, string> = { microsoft: "Microsoft", slack: "Slack" };
  const READS: Record<Provider, string> = {
    microsoft: "Reads Outlook calendar and mail",
    slack: "A reaction makes a task",
  };
  let connections = $state<State | null>(null);
  let error = $state<Record<Provider, string>>({ microsoft: "", slack: "" });
  let note = $state<Record<Provider, string>>({ microsoft: "", slack: "" });
  let busy = $state("");
  let clientId = $state<Record<Provider, string>>({ microsoft: "", slack: "" });
  let reaction = $state("");
  /** Whether each provider's one-time setup is unfolded. */
  let setup = $state<Record<Provider, boolean>>({ microsoft: false, slack: false });
  let pending = $state<{ provider: Provider; ticket: string; url: string } | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let mounted = true;

  function show(next: State) {
    connections = next;
    clientId = { microsoft: next.microsoft.client_id, slack: next.slack.client_id };
    reaction = next.slack.reaction;
  }
  async function run(provider: Provider, action: string, body: object = {}, done = "") {
    if (busy) return;
    busy = `${provider}:${action}`; error[provider] = ""; note[provider] = "";
    try { show(await api<State>(`/connect/${provider}/${action}`, body)); note[provider] = done; }
    catch (cause) { error[provider] = (cause as Error).message; await refresh(); }
    finally { busy = ""; }
  }
  async function refresh() {
    try { show(await api<State>("/connect")); }
    catch (cause) { error.microsoft = (cause as Error).message; }
  }
  onMount(() => void refresh());
  onDestroy(() => { mounted = false; clearTimeout(timer); });

  async function connect(provider: Provider) {
    if (busy) return;
    busy = `${provider}:start`; error[provider] = ""; note[provider] = "";
    try {
      const started = await api<{ ticket: string; url: string }>(`/connect/${provider}/start`, {});
      pending = { provider, ...started };
      timer = setTimeout(poll, 800);
    } catch (cause) { error[provider] = (cause as Error).message; }
    finally { busy = ""; }
  }
  async function poll() {
    const current = pending;
    if (!current || !mounted) return;
    try {
      const result = await api<{ status: string; error?: string }>(`/connect/${current.provider}/poll`, { ticket: current.ticket });
      if (current !== pending || !mounted) return;
      if (result.status === "pending") { timer = setTimeout(poll, 1000); return; }
      pending = null;
      if (result.status !== "connected") error[current.provider] = result.error ?? `${LABEL[current.provider]} sign-in could not complete.`;
      await refresh();
    } catch (cause) { if (current === pending && mounted) { pending = null; error[current.provider] = (cause as Error).message; } }
  }
  async function cancel() {
    clearTimeout(timer);
    const current = pending;
    pending = null;
    if (current) await api(`/connect/${current.provider}/cancel`, { ticket: current.ticket }).catch(() => {});
  }
  function disconnect(provider: Provider) {
    const keeps = provider === "microsoft" ? "Its calendars leave rika!; mail Rika already read stays." : "Tasks already made stay.";
    if (!window.confirm(`Disconnect ${LABEL[provider]}? ${keeps}`)) return;
    void run(provider, "disconnect");
  }
  async function copyManifest() {
    if (!connections) return;
    try { await navigator.clipboard.writeText(connections.slack.manifest); note.slack = "Manifest copied."; error.slack = ""; }
    catch { error.slack = "Clipboard unavailable; the manifest is in the guide under Slack."; }
  }
  const when = (value: string | null) => (value ? `Synced ${new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : "Not synced yet");
</script>

{#each ["microsoft", "slack"] as const as provider (provider)}
  {@const item = connections?.[provider]}
  <div class="set-row" data-provider={provider}>
    <span class="set-label">{LABEL[provider]}</span>
    {#if !connections || !item}
      {#if !error[provider]}<span class="set-desc" role="status">Loading…</span>{/if}
    {:else if item.connected}<span class="set-desc" title={when(item.last_sync)}>{item.account}</span>
    {:else if pending?.provider === provider}<span class="set-desc" role="status">Finish signing in in your browser.</span>
    {:else}<span class="set-desc">{READS[provider]}</span>{/if}
    {#if connections && item}
      <span class="set-end">
        {#if pending?.provider === provider}
          <button type="button" class="text-button" onclick={cancel}>Cancel</button>
          <a class="button" href={pending.url} target="_blank" rel="noopener noreferrer">Open sign-in</a>
        {:else if item.connected}
          <button type="button" class="text-button" disabled={!!busy} title={when(item.last_sync)} onclick={() => run(provider, "sync", {}, "Synced.")}>{busy === `${provider}:sync` ? "Syncing…" : "Sync now"}</button>
          <button type="button" class="button" disabled={!!busy} onclick={() => disconnect(provider)}>Disconnect</button>
        {:else}
          {#if item.client_id || setup[provider]}<button type="button" class="text-button" aria-expanded={setup[provider]} onclick={() => (setup[provider] = !setup[provider])}>{setup[provider] ? "Close" : "Set up"}</button>{/if}
          {#if item.client_id}<button type="button" class="button" disabled={connections.demo || !!busy || !!pending} onclick={() => connect(provider)}>Connect</button>
          {:else if !setup[provider]}<button type="button" class="button" aria-expanded={false} onclick={() => (setup[provider] = true)}>Set up</button>{/if}
        {/if}
      </span>
    {/if}
  </div>
  {#if connections && item}
    {#if provider === "slack" && item.connected}
      <form class="set-row" onsubmit={(event) => { event.preventDefault(); void run("slack", "config", { reaction }, "Saved."); }}>
        <label class="set-label" for="connect-slack-reaction">Task emoji</label>
        <span class="set-desc">React with it to make a task</span>
        <span class="set-end">
          {#if reaction.trim() !== connections.slack.reaction}<button type="submit" class="text-button" disabled={!!busy}>Save</button>{/if}
          <input id="connect-slack-reaction" class="set-short" type="text" autocomplete="off" spellcheck="false" bind:value={reaction} />
        </span>
      </form>
    {/if}
    {#if !item.connected && setup[provider]}
      <ol class="setup">
        {#if provider === "microsoft"}
          <li>Open <strong>entra.microsoft.com</strong>, App registrations, New registration.</li>
          <li>Under “Mobile and desktop applications”, add the redirect <code>{connections.microsoft.redirect}</code>.</li>
        {:else}
          <li><button type="button" class="text-button" onclick={copyManifest}>Copy the manifest</button></li>
          <li>Open <strong>api.slack.com/apps</strong>, Create New App, From a manifest, and paste it.</li>
        {/if}
        <li>Paste the app's client ID here.</li>
      </ol>
      <form class="set-row plain" onsubmit={(event) => { event.preventDefault(); void run(provider, "config", { client_id: clientId[provider] }, "Saved. Now connect."); }}>
        <label class="set-label" for={`connect-${provider}-client`}>Client ID</label>
        <span class="set-end">
          <input id={`connect-${provider}-client`} type="text" autocomplete="off" spellcheck="false" bind:value={clientId[provider]} disabled={connections.demo}
            placeholder={provider === "microsoft" ? "00000000-0000-0000-0000-000000000000" : "1234567890.1234567890"} />
          <button type="submit" class="button" disabled={connections.demo || !!busy || clientId[provider].trim() === item.client_id}>Save</button>
        </span>
      </form>
    {/if}
    {#if item.error && !error[provider]}<p class="set-note bad" role="status">{item.connected ? `Last sync: ${item.error}` : item.error}</p>{/if}
  {/if}
  {#if note[provider]}<p class="set-note" role="status">{note[provider]}</p>{/if}
  {#if error[provider]}<p class="set-note bad" role="alert">{error[provider]}</p>{/if}
{/each}

<style>
  .setup {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 2px 0 6px 1.4em;
    color: var(--muted);
    font-size: var(--fs-control);
    line-height: 1.5;
  }
  .setup strong {
    color: var(--ink);
    font-weight: 500;
  }
  .setup code {
    overflow-wrap: anywhere;
  }
  :global(:root .settings-rows) form.plain {
    border-top: 0;
  }
</style>
