<script lang="ts">
  import type { Desk } from "./desk.svelte";
  import { brief } from "./parts";
  import type { Finding, Line } from "./types";

  /** What the checks say about one part. For a line the person can say that it is true, which adds it to their facts. */
  let { desk, found, line = null }: { desk: Desk; found: Finding[]; line?: Line | null } = $props();
  const PARTS = [["implemented", "I built it"], ["designed", "I designed it"], ["contributed", "I did part of it"], ["assisted", "I helped"], ["owned", "It was all mine"], ["led", "I led it"]];
  const told = $derived(found.filter((one) => one.level !== "info"));
  let asking = $state(false);
</script>

{#if told.length}
  <div class="problems">
    {#each told as one (one.message)}<p title={one.message}><i class="mark"></i><span>{brief(one)}</span></p>{/each}
    {#if line && desk.unknown(told)}
      <div class="parts">
        {#if asking}{#each PARTS as [role, said] (role)}<button type="button" class="button" onclick={() => void desk.confirm(line, role)}>{said}</button>{/each}
        {:else}<button type="button" class="button" title="Adds it to your facts" onclick={() => (asking = true)}>It is true</button>{/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .problems {
    display: grid;
    gap: 6px;
  }
  p {
    display: flex;
    gap: 9px;
    margin: 0;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .mark {
    flex: none;
    width: 7px;
    height: 7px;
    margin-top: 0.5em;
    border-radius: min(50%, calc(var(--r-panel) * 9));
    background: var(--warning);
  }
  .parts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
</style>
