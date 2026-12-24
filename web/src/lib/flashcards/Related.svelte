<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import { isNoteKind } from "../notes/place";
  import type { Reference } from "./types";

  /** Pages, cards and sheets that speak of the same things as `text`; loaded when this is drawn. */
  let { text, noteId, onopen, linkable, onlink }: {
    text: string;
    noteId?: number;
    onopen: (reference: Reference) => void;
    /** Whether the text names this page without linking to it. */
    linkable?: (reference: Reference) => boolean;
    onlink?: (reference: Reference) => void;
  } = $props();
  type Group = "linked" | "unlinked" | "related";
  const LABELS: [Group, string][] = [["linked", "Linked"], ["unlinked", "Mentioned"], ["related", "Related"]];
  let found = $state<Record<Group, Reference[]> | null>(null);
  let error = $state("");
  const groups = $derived(found ? LABELS.filter(([group]) => found![group]?.length) : []);

  onMount(async () => {
    const words = text.replace(/<[^>]*>/g, " ").trim().slice(0, 20_000);
    try {
      found = words ? await api("/backlinks/related", { text: words, ...(noteId ? { exclude: `flashcard_note:${noteId}` } : {}) }) : { linked: [], unlinked: [], related: [] };
    } catch (cause) { error = (cause as Error).message; }
  });

  function open(reference: Reference) {
    if (reference.kind !== "flashcard_note") location.hash = isNoteKind(reference.view) ? `#${reference.view}/${reference.id}` : `#${reference.view}`;
    onopen(reference);
  }
</script>

<div class="related">
  {#if error}<p role="alert">{error}</p>
  {:else if !found}<p role="status">Looking…</p>
  {:else}
    {#each groups as [group, label] (group)}
      <span class="section-head">{label}</span>
      <ul>
        {#each found[group] as reference (`${reference.kind}:${reference.id}`)}
          <li>
            <button type="button" class="open" onclick={() => open(reference)}><span>{reference.title}</span><small>{reference.snippet}</small></button>
            {#if group === "unlinked" && linkable?.(reference)}<button type="button" class="text-button" onclick={() => onlink?.(reference)}>Link</button>{/if}
          </li>
        {/each}
      </ul>
    {:else}<p>Nothing related.</p>{/each}
  {/if}
</div>

<style>
  .related {
    display: grid;
    gap: 4px;
    width: 100%;
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .open {
    display: grid;
    flex: 1;
    gap: 2px;
    min-width: 0;
    padding: 7px 8px;
    border-radius: var(--r-item);
    background: none;
    text-align: left;
  }
  .open:hover {
    background: var(--wash);
  }
  .open > * {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .open span {
    font-size: var(--fs-control);
  }
  small {
    color: var(--muted);
    font-size: var(--fs-label);
  }
</style>
