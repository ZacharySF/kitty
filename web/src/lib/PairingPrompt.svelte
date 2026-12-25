<script lang="ts">
  // An app asking to connect, above whatever page is open and never in its way; Settings → Devices and apps lists them all.
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import "./rika/rika.css";
  import { CLIENTS_EVENT, decide, kindLabel, loadClients, scopeLabel, type ClientsState, type PairingRequest } from "./clients";

  let requests = $state<PairingRequest[]>([]);
  let busy = $state(false);
  let error = $state("");

  async function refresh() {
    try { requests = (await loadClients()).requests; }
    catch { /* The prompt stays quiet; Settings reports errors. */ }
  }
  onMount(() => {
    void refresh();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 4000);
    const adopt = (event: Event) => { requests = (event as CustomEvent<ClientsState>).detail.requests; };
    window.addEventListener(CLIENTS_EVENT, adopt);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener(CLIENTS_EVENT, adopt);
      window.removeEventListener("focus", refresh);
    };
  });
  async function answer(request: PairingRequest, approve: boolean) {
    if (busy) return;
    busy = true; error = "";
    try { requests = (await decide(request.id, approve)).requests; }
    catch (cause) { error = (cause as Error).message; await refresh(); }
    finally { busy = false; }
  }
</script>

{#each requests as request (request.id)}
  <article class="rika-ask pairing" role="status" aria-label="Connection request">
    <header><h3>{request.name} wants to connect</h3><span class="state">{kindLabel(request.kind)}</span></header>
    <p>It could {scopeLabel(request.scopes)}. Approve only if it shows this code: <strong>{request.code}</strong></p>
    <footer>
      <button type="button" class="button" disabled={busy} onclick={() => answer(request, false)}>Deny</button>
      <button type="button" class="button primary" disabled={busy} onclick={() => answer(request, true)}>Approve</button>
    </footer>
  </article>
{/each}
{#if error}<div class="error-banner" role="alert">{error}<button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (error = "")}><Icon name="close" size={14} /></button></div>{/if}

<style>
  .pairing {
    flex: none;
    margin: 12px 12px 0;
  }
  p {
    margin: -6px 0 0;
    padding: 0 14px 12px;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  strong {
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }
</style>
