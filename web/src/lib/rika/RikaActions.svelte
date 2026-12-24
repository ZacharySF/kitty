<script lang="ts">
  import type { RikaAction } from "./rika";
  import { rika } from "./session.svelte";

  /** What a turn of Rika's did, a line each, with Undo for what can be taken back. A long turn shows its first few. */
  let { actions, title }: { actions: RikaAction[]; title?: string } = $props();
  const SHOWN = 5;
  let all = $state(false);
  const undoable = $derived(actions.filter((action) => action.reversible && action.status === "done"));
  const shown = $derived(all ? actions : actions.slice(0, SHOWN));
</script>

<ul aria-label="What Rika did" {title}>
  {#each shown as action (action.id)}
    <li data-status={action.status}>
      <span>{action.summary}</span>
      {#if action.status !== "done"}<small>{action.status === "undone" ? "Undone" : "Failed"}</small>
      {:else if action.reversible}<button type="button" class="text-button" aria-label={`Undo: ${action.summary}`} onclick={() => void rika.undo(action.id)}>Undo</button>{/if}
    </li>
  {/each}
  {#if actions.length > SHOWN || undoable.length > 1}
    <li class="foot">
      {#if actions.length > SHOWN}<button type="button" class="text-button" aria-expanded={all} onclick={() => (all = !all)}>{all ? "Show fewer" : `${actions.length - SHOWN} more`}</button>{/if}
      {#if undoable.length > 1}<button type="button" class="text-button all" onclick={() => void rika.undoAll(undoable.map((action) => action.id))}>Undo all</button>{/if}
    </li>
  {/if}
</ul>

<style>
  ul {
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--hairline);
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 34px;
    border-bottom: 1px solid var(--hairline);
    color: var(--muted);
    font-size: var(--fs-control);
    line-height: 1.4;
  }
  span {
    flex: 1;
    min-width: 0;
    padding-block: 6px;
    overflow-wrap: anywhere;
  }
  [data-status="undone"] span {
    color: var(--subtle);
    text-decoration: line-through;
  }
  small {
    color: var(--subtle);
    font-size: var(--fs-label);
  }
  [data-status="failed"] small {
    color: var(--error);
  }
  button {
    flex: none;
    min-height: 30px;
    color: var(--ink);
  }
  .foot {
    border-bottom: 0;
  }
  .foot button {
    color: var(--muted);
  }
  .all {
    margin-left: auto;
  }
</style>
