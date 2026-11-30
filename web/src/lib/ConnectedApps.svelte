<script lang="ts">
  import { onMount } from "svelte";
  import { Button, Panel } from "@nunera/bracket";
  import StatusDot from "./ui/StatusDot.svelte";
  import { CLIENTS_EVENT, decide, kindLabel, loadClients, revoke, scopeLabel, type ClientsState, type PairedClient } from "./clients";

  let connected = $state<ClientsState | null>(null);
  let error = $state("");
  let busy = $state(false);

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
  const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "never");
  const can = (scopes: string[]) => scopes.map((scope) => scopeLabel([scope])).join(" and ");
  const about = (item: { kind: string; origin: string | null }) => `${kindLabel(item.kind)}${item.origin ? ` (${item.origin})` : ""}`;
</script>

<Panel title="Connected apps" aria-label="Connected apps">
  {#if connected}
    {#if connected.requests.length}<p class="set-note">Approve only if the app shows the same code.</p>{/if}
    <ul class="rows">
      {#each connected.requests as request (request.id)}
        <li class="set-row" title={`${about(request)}. Expires after five minutes.`}>
          <span class="set-label"><StatusDot state="unsaved" detail="Waiting for your approval" />{request.name}</span>
          <span class="set-desc">Wants to {can(request.scopes)}</span>
          <span class="set-end">
            <span class="code" aria-label={`Pairing code ${request.code}`}>{request.code}</span>
            <Button size="sm" intent="primary" disabled={busy} onclick={() => run(() => decide(request.id, true))}>Approve</Button>
            <Button size="sm" variant="ghost" disabled={busy} onclick={() => run(() => decide(request.id, false))}>Deny</Button>
          </span>
        </li>
      {/each}
      {#each connected.clients as client (client.id)}
        <li class="set-row" title={`Can ${can(client.scopes)}. Connected ${when(client.created_at)}, last used ${when(client.last_used_at)}.`}>
          <span class="set-label">{client.name}</span>
          <span class="set-desc">{about(client)}</span>
          <span class="set-end"><Button size="sm" disabled={busy} onclick={() => remove(client)}>Revoke</Button></span>
        </li>
      {:else}
        {#if !connected.requests.length}<li class="set-row"><span class="set-desc">No connected apps.</span></li>{/if}
      {/each}
      {#if connected.address}
        <li class="set-row">
          <span class="set-label" title="Apps pair through .private/endpoint.json. A browser extension cannot read files: paste this address into its side panel once.">Extension address</span>
          <code class="set-desc">{connected.address}</code>
          <span class="set-end">
            <Button size="sm" variant="ghost" aria-label="Copy extension address"
              onclick={() => connected?.address && void navigator.clipboard.writeText(connected.address).catch(() => {})}>Copy</Button>
          </span>
        </li>
      {/if}
    </ul>
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if error}<p class="set-note" role="alert">{error}</p>{/if}
</Panel>

<style>
  ul.rows { list-style: none; }
  .set-row { flex-wrap: wrap; }
  .set-note:first-child { margin: 0 0 4px; }
  .code { font-size: 15px; letter-spacing: .08em; font-variant-numeric: tabular-nums; }
  code.set-desc { font-size: 12px; overflow-wrap: anywhere; }
</style>
