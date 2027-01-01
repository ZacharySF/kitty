<script lang="ts">
  import { onMount } from "svelte";
  import { CLIENTS_EVENT, decide, kindLabel, loadClients, revoke, scopeLabel, works, type ClientsState } from "./clients";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";

  /** Settings → Devices and apps, the apps: those asking for access, those that have it, and the browser extension's address. */
  let connected = $state<ClientsState | null>(null);
  let error = $state("");
  let busy = $state(false);
  let copied = $state(false);

  async function refresh() {
    try { connected = await loadClients(); error = ""; }
    catch (cause) { error = (cause as Error).message; }
  }
  onMount(() => {
    void refresh();
    // Waiting requests appear while Settings is open; they expire after a few minutes.
    const timer = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 4000);
    const adopt = (event: Event) => { connected = (event as CustomEvent<ClientsState>).detail; };
    window.addEventListener(CLIENTS_EVENT, adopt);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener(CLIENTS_EVENT, adopt);
      window.removeEventListener("focus", refresh);
    };
  });
  async function run(action: () => Promise<ClientsState>) {
    if (busy) return;
    busy = true; error = "";
    try { connected = await action(); }
    catch (cause) { error = (cause as Error).message; await refresh(); }
    finally { busy = false; }
  }
  async function copy(address: string) {
    copied = await navigator.clipboard.writeText(address).then(() => true, () => false);
  }
  const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "never");
  const about = (item: { kind: string; origin: string | null }) => `${kindLabel(item.kind)}${item.origin ? ` (${item.origin})` : ""}`;
</script>

<section class="set-group" aria-label="Apps">
  {#if connected}
    <ul>
      {#each connected.requests as request (request.id)}
        <li><Row label={request.name} title={about(request)}>wants to <span class="is">{scopeLabel(request.scopes)}</span>, code <span class="code" role="img" aria-label={`Pairing code ${request.code}`}>{request.code}</span>, <Act label="approve" name={`Approve ${request.name}`} note="Approve only if the app shows the same code." disabled={busy} onact={() => run(() => decide(request.id, true))} />, <Act label="deny" name={`Deny ${request.name}`} disabled={busy} onact={() => run(() => decide(request.id, false))} /></Row></li>
      {/each}
      {#each connected.clients as client (client.id)}
        <li><Row label={client.name} title={`${about(client)}\nConnected ${when(client.created_at)}, last used ${when(client.last_used_at)}`}><span class="is">{works(client) ? `can ${scopeLabel(client.scopes)}` : kindLabel(client.kind).toLowerCase()}</span>, <Act label="revoke" name={`Revoke ${client.name}`} note="It loses access at once and has to pair again." disabled={busy} onact={() => run(() => revoke(client.id))} /></Row></li>
      {:else}{#if !connected.requests.length}<li><Row label="Apps with access"><span class="is">none</span></Row></li>{/if}{/each}
    </ul>
    {#if connected.address}
      {@const address = connected.address}
      <Row label="Address for the browser extension"><span class="is">{address}</span>, <Act label={copied ? "copied" : "copy"} name="Copy extension address" onact={() => copy(address)} /></Row>
    {/if}
  {/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>

<style>
  .code {
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }
</style>
