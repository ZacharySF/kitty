<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../api";
  import Act from "../../settings/Act.svelte";
  import More from "../../settings/More.svelte";
  import Row from "../../settings/Row.svelte";
  import { Turns } from "../../settings/turns.svelte";
  import type { Route, RoutesState, RouteTier } from "./settings";

  /**
   * Settings → Rika → Learned shortcuts: per kind of request, the cheapest way that worked and how often it ran. Forget
   * drops one, so the next request of that kind is worked out afresh. Stays on this machine.
   */
  const SHOWN = 5;
  const WAY: Record<RouteTier, string> = { direct: "without a model", fast: "quick model", standard: "everyday model", deep: "big model" };
  let routes = $state.raw<Route[] | null>(null);
  let all = $state(false);
  const turns = new Turns();
  const refresh = () => turns.run("load", async () => { routes = (await api<RoutesState>("/rika/routes")).routes; });
  const forget = ({ label, signature }: Route) => turns.run(signature, async () => {
    try { routes = (await api<RoutesState>("/rika/routes/forget", { signature })).routes; }
    catch (cause) { throw new Error(`Could not forget “${label}”: ${(cause as Error).message}`); }
  });
  onMount(() => void refresh());
</script>

<More>
  <section class="set-group" aria-label="Learned shortcuts">
    {#if routes?.length}
      <h2>Learned shortcuts</h2>
      <ul>
        {#each all ? routes : routes.slice(0, SHOWN) as route (route.signature)}
          <li><Row label={route.label} title={route.example ? `For example: “${route.example}”` : undefined}><span class="is">{route.shortcut?.active ? WAY.direct : WAY[route.tier]}, used {route.uses === 1 ? "once" : `${route.uses} times`}</span>, <Act label="forget" name={`Forget ${route.label}`} disabled={turns.busy === route.signature} onact={() => void forget(route)} /></Row></li>
        {/each}
        {#if !all && routes.length > SHOWN}<li><Row><Act label={`all ${routes.length}`} name={`Show all ${routes.length}`} onact={() => (all = true)} /></Row></li>{/if}
      </ul>
    {:else if routes}<Row label="Learned shortcuts"><span class="is">none yet</span></Row>{/if}
    {#if turns.error}<Row><span class="bad" role="alert">{turns.error}</span>, <Act label="try again" onact={refresh} /></Row>{/if}
  </section>
</More>
