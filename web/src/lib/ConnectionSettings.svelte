<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { api } from "./api";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import Word from "./settings/Word.svelte";
  import { words } from "./settings/words";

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
  /** Whether each provider's one-time setup is unfolded. */
  let setup = $state<Record<Provider, boolean>>({ microsoft: false, slack: false });
  let pending = $state<{ provider: Provider; ticket: string; url: string } | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let mounted = true;

  const CLIENT = { microsoft: words({ example: "00000000-0000-0000-0000-000000000000" }), slack: words({ example: "1234567890.1234567890" }) };
  const KEEPS: Record<Provider, string> = { microsoft: "Its calendars leave rika!; mail Rika already read stays.", slack: "Tasks already made stay." };
  async function run(provider: Provider, action: string, body: object = {}, done = "") {
    if (busy) return false;
    busy = `${provider}:${action}`; error[provider] = ""; note[provider] = "";
    try { connections = await api<State>(`/connect/${provider}/${action}`, body); note[provider] = done; return true; }
    catch (cause) { error[provider] = (cause as Error).message; await refresh(); return false; }
    finally { busy = ""; }
  }
  async function refresh() {
    try { connections = await api<State>("/connect"); }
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
  async function copyManifest() {
    if (!connections) return;
    try { await navigator.clipboard.writeText(connections.slack.manifest); note.slack = "Manifest copied."; error.slack = ""; }
    catch { error.slack = "Clipboard unavailable; the manifest is in the guide under Slack."; }
  }
  const when = (value: string | null) => (value ? `Synced ${new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : "Not synced yet");
</script>

{#each ["microsoft", "slack"] as const as provider (provider)}
  {@const item = connections?.[provider]}
  {@const label = LABEL[provider]}
  {#if connections && item}
    <Row {label} title={item.connected ? when(item.last_sync) : READS[provider]} data-provider={provider}>
      {#if pending?.provider === provider}<span class="is" role="status">finish signing in in your browser</span>, <Act label="open sign-in" href={pending.url} />, <Act label="cancel" name={`Cancel ${label} sign-in`} onact={cancel} />
      {:else if item.connected}<span class="is">{item.account}</span>, <Act label={busy === `${provider}:sync` ? "syncing" : "sync now"} name={`Sync ${label} now`} disabled={!!busy} onact={() => run(provider, "sync", {}, "Synced.")} />, <Act label="disconnect" name={`Disconnect ${label}`} note={KEEPS[provider]} disabled={!!busy} onact={() => run(provider, "disconnect")} />
      {:else}<span class="is">not connected</span>, {#if item.client_id}<Act label="connect" name={`Connect ${label}`} disabled={connections.demo || !!busy || !!pending} onact={() => connect(provider)} />,{" "}{/if}<Act label="set up" name={`Set up ${label}`} expanded={setup[provider]} onact={() => (setup[provider] = !setup[provider])} />{/if}
    </Row>
    {#if provider === "slack" && item.connected}
      <Row label="Task emoji" title="React with it to make a task"><Word value={connections.slack.reaction} kind={words()} title="React with it to make a task" onchange={(reaction) => run("slack", "config", { reaction })} /></Row>
    {/if}
    {#if !item.connected && setup[provider]}
      <ol class="set-note">
        {#if provider === "microsoft"}
          <li>Open <span class="is">entra.microsoft.com</span>, App registrations, New registration.</li>
          <li>Under “Mobile and desktop applications”, add the redirect <code class="is">{connections.microsoft.redirect}</code>.</li>
        {:else}
          <li><Act label="Copy the manifest" onact={copyManifest} />.</li>
          <li>Open <span class="is">api.slack.com/apps</span>, Create New App, From a manifest, and paste it.</li>
        {/if}
        <li>Write the app's client ID here.</li>
      </ol>
      <Row label={`${label} client ID`}><Word value={item.client_id} kind={CLIENT[provider]} disabled={connections.demo} onchange={(client_id) => run(provider, "config", { client_id }, "Saved. Now connect.")} /></Row>
    {/if}
    {#if item.error && !error[provider]}<p class="set-note bad" role="status">{item.connected ? `Last sync: ${item.error}` : item.error}</p>{/if}
  {/if}
  {#if note[provider]}<p class="set-note" role="status">{note[provider]}</p>{/if}
  {#if error[provider]}<p class="set-note bad" role="alert">{error[provider]}</p>{/if}
{/each}

<style>
  ol {
    padding-left: 1.4em;
    overflow-wrap: anywhere;
  }
</style>
