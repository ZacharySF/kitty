<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../api";
  import type { Route, RoutesState, RouteTier } from "./settings";

  /**
   * Settings → Rika → Learned shortcuts: per kind of request, the cheapest way that worked and how often it ran. Forget
   * drops one, so the next request of that kind is worked out afresh. Stays on this machine.
   */
  const SHOWN = 5;
  const WAY: Record<RouteTier, string> = { direct: "Without a model", fast: "Quick model", standard: "Everyday model", deep: "Big model" };
  let routes = $state<Route[] | null>(null);
  let error = $state("");
  let forgetting = $state("");
  let all = $state(false);

  async function refresh() {
    try {
      routes = (await api<RoutesState>("/rika/routes")).routes;
      error = "";
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  async function forget(route: Route) {
    forgetting = route.signature;
    try {
      routes = (await api<RoutesState>("/rika/routes/forget", { signature: route.signature })).routes;
      error = "";
    } catch (cause) {
      error = `Could not forget “${route.label}”: ${(cause as Error).message}`;
    } finally {
      forgetting = "";
    }
  }
  onMount(() => void refresh());
</script>

<section class="set-group" aria-label="Learned shortcuts">
  <div class="set-head"><h2>Learned shortcuts</h2></div>
  {#if routes}
    <ul class="rows">
      {#each all ? routes : routes.slice(0, SHOWN) as route (route.signature)}
        <li class="set-row">
          <span class="set-label" title={route.example ? `For example: “${route.example}”` : undefined}>{route.label}</span>
          <span class="set-desc">{route.shortcut?.active ? WAY.direct : WAY[route.tier]}, used {route.uses === 1 ? "once" : `${route.uses} times`}</span>
          <span class="set-end"><button type="button" class="text-button" aria-label={`Forget ${route.label}`} disabled={forgetting === route.signature} onclick={() => void forget(route)}>Forget</button></span>
        </li>
      {:else}<li class="set-row"><span class="set-desc">None yet. Rika learns them from what you ask.</span></li>{/each}
      {#if !all && routes.length > SHOWN}
        <li class="set-row"><button type="button" class="text-button" onclick={() => (all = true)}>Show all {routes.length}</button></li>
      {/if}
    </ul>
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error} <button type="button" class="text-button" onclick={refresh}>Retry</button></p>{/if}
</section>

<style>
  .set-label {
    min-width: 220px;
  }
</style>
