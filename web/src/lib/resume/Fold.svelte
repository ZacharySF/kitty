<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Desk } from "./desk.svelte";

  /** One part of the review under its name, with how many things there need work. It stays as the person left it; one nobody touched is open while something needs work. */
  let { desk, name, count = 0, open = count > 0, children }: { desk: Desk; name: string; count?: number; open?: boolean; children: Snippet } = $props();
  const shown = $derived(desk.folds[name] ?? open);
</script>

<details open={shown} ontoggle={(event) => { if (event.currentTarget.open !== shown) desk.fold(name, event.currentTarget.open); }}>
  <summary class="choice"><h3>{name}</h3>{#if count}<small>{count} to fix</small>{/if}</summary>
  {#if shown}<div>{@render children()}</div>{/if}
</details>

<style>
  details {
    border-top: 1px solid var(--hairline);
  }
  summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 44px;
    margin-inline: -10px;
    padding: 0 10px;
    border-radius: var(--r-item);
    list-style: none;
    cursor: pointer;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  h3 {
    margin: 0;
    font-size: calc(var(--fs-control) + 2px);
    font-weight: 600;
  }
  small {
    color: var(--warning);
    font-size: var(--fs-control);
  }
  div {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    padding: 2px 0 20px;
  }
</style>
