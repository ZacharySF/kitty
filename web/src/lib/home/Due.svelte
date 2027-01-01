<script lang="ts">
  import { flip } from "svelte/animate";
  import { fade } from "svelte/transition";
  import { still } from "../motion";
  import type { Row } from "../upNext";
  import { upNext } from "../upNext.svelte";
  import { dueName, dueWord } from "./things";
  import type { Waiting } from "./waiting.svelte";

  /** The next things due, each with a box when one points at it. The one the line says leaves its place empty. */
  let { waiting, said, onopen }: { waiting: Waiting; said: string | null; onopen: (row: Row) => void } = $props();
</script>

<ul class="due" aria-label="Due" data-on-art={waiting.due.length ? "" : undefined}>
  {#each waiting.due as { row, done } (row.key)}
    <li class="thing-row" class:said={said === row.key} class:done inert={said === row.key} aria-hidden={said === row.key || undefined} animate:flip={{ duration: still() ? 0 : 700 }} transition:fade={{ duration: still() ? 0 : 400 }}>
      <input type="checkbox" aria-label={`Done: ${row.title}`} checked={done} disabled={done} onchange={() => void waiting.tick(row.key)} />
      <button type="button" title={dueName(row)} onclick={() => onopen(row)}><b>{dueName(row)}</b><small>{dueWord(row, upNext.now)}</small></button>
    </li>
  {/each}
</ul>
{#if upNext.error}<p role="alert">{upNext.error}</p>{/if}

<style>
  li {
    gap: 9px;
  }
  button {
    flex: 1;
  }
  b {
    flex: 1;
  }
  input {
    flex: none;
    opacity: 0;
    transition: opacity 200ms;
  }
  li:is(:hover, :focus-within, .done) input {
    opacity: 1;
  }
  .done b {
    color: var(--subtle);
  }
  p {
    margin: 0;
    padding-left: 26px;
    color: var(--muted);
    font-size: 13px;
    line-height: 20px;
  }
  @media (hover: none) {
    input {
      opacity: 1;
    }
  }
</style>
