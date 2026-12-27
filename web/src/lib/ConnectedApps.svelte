<script lang="ts">
  import { onMount } from "svelte";
  import { CLIENTS_EVENT, decide, kindLabel, loadClients, revoke, scopeLabel, works, type ClientsState, type PairedClient } from "./clients";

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
  function remove(client: PairedClient) {
    if (!window.confirm(`Revoke ${client.name}? It loses access to rika! at once and has to pair again.`)) return;
    void run(() => revoke(client.id));
  }
  async function copy(address: string) {
    copied = await navigator.clipboard.writeText(address).then(() => true, () => false);
  }
  const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "never");
  const can = scopeLabel;
  const about = (item: { kind: string; origin: string | null }) => `${kindLabel(item.kind)}${item.origin ? ` (${item.origin})` : ""}`;
</script>

<section class="set-group" aria-label="Apps">
  <div class="set-head"><h2>Apps</h2></div>
  {#if connected}
    {#if connected.requests.length}<p class="set-note warn">Approve only if the app shows the same code.</p>{/if}
    <ul class="rows">
      {#each connected.requests as request (request.id)}
        <li class="set-row" title={about(request)}>
          <span class="set-label">{request.name}</span>
          <span class="set-desc">Wants to {can(request.scopes)}</span>
          <span class="set-end">
            <span class="code" aria-label={`Pairing code ${request.code}`}>{request.code}</span>
            <button type="button" class="button" disabled={busy} onclick={() => run(() => decide(request.id, false))}>Deny</button>
            <button type="button" class="button primary" disabled={busy} onclick={() => run(() => decide(request.id, true))}>Approve</button>
          </span>
        </li>
      {/each}
      {#each connected.clients as client (client.id)}
        <li class="set-row" title={`${about(client)}\nConnected ${when(client.created_at)}, last used ${when(client.last_used_at)}`}>
          <span class="set-label">{client.name}</span>
          <span class="set-desc">{works(client) ? `Can ${can(client.scopes)}` : kindLabel(client.kind)}</span>
          <span class="set-end"><button type="button" class="button" disabled={busy} aria-label={`Revoke ${client.name}`} onclick={() => remove(client)}>Revoke</button></span>
        </li>
      {:else}
        {#if !connected.requests.length}<li class="set-row"><span class="set-desc">No app has access.</span></li>{/if}
      {/each}
    </ul>
    {#if connected.address}
      {@const address = connected.address}
      <div class="set-row">
        <span class="set-label">Browser extension</span>
        <span class="set-desc">Paste this address into it once</span>
        <span class="set-end">{address}<button type="button" class="button" aria-label="Copy extension address" onclick={() => copy(address)}>{copied ? "Copied" : "Copy"}</button></span>
      </div>
    {/if}
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>

<style>
  .code {
    color: var(--ink);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
</style>
