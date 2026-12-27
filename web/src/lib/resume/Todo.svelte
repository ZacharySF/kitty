<script lang="ts">
  import type { Desk } from "./desk.svelte";
  import { points } from "./parts";

  /** Rows that say what to do and why. Resting on one shows its place on the page, and a press opens it. */
  type Row = { title?: string; why?: string; /** Said at the end of the row. */ note?: string; tone?: "good" | "warn"; gain?: number; key: string | null };
  let { desk, rows, numbered = false }: { desk: Desk; rows: Row[]; numbered?: boolean } = $props();
</script>

<svelte:element this={numbered ? "ol" : "ul"} class:numbered>
  {#each rows as { title, why, note, tone, gain, key }, i (i)}
    {#snippet said()}<span>{#if title}<b>{title}</b>{/if}{#if why}<small title={why}>{why}</small>{/if}</span>{#if note}<i class={tone}>{note}</i>{:else if gain && points(gain)}<i title="What it adds to the fit">{points(gain)}</i>{/if}{/snippet}
    <li>
      {#if key}
        <button type="button" class="choice" onclick={() => desk.selectKey(key)} onpointerenter={() => (desk.pointed = key)} onpointerleave={() => (desk.pointed = null)} onfocus={() => (desk.pointed = key)} onblur={() => (desk.pointed = null)}>{@render said()}</button>
      {:else}<div>{@render said()}</div>{/if}
    </li>
  {/each}
</svelte:element>

<style>
  ol,
  ul {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin: 0 -10px;
    padding: 0;
    list-style: none;
    counter-reset: row;
  }
  button,
  div {
    display: flex;
    align-items: baseline;
    gap: 12px;
    width: 100%;
    padding: 7px 10px;
    border-radius: min(10px, var(--r-card));
    background: none;
    text-align: start;
  }
  .numbered li {
    counter-increment: row;
  }
  .numbered :is(button, div)::before {
    content: counter(row);
    flex: none;
    width: 1.2ch;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  span {
    flex: 1;
    min-width: 0;
  }
  b {
    font-weight: 600;
  }
  small {
    display: -webkit-box;
    overflow: hidden;
    color: var(--muted);
    font-size: var(--fs-control);
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  i {
    flex: none;
    color: var(--muted);
    font-size: var(--fs-control);
    font-style: normal;
    font-variant-numeric: tabular-nums;
  }
  .good {
    color: var(--success);
  }
  .warn {
    color: var(--warning);
  }
</style>
