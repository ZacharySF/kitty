<script lang="ts">
  // Trash: deleted pages, blocks and maps, newest first, kept for the
  // 30-day history window and then purged. Restoring brings back everything that one
  // delete sent to Trash, as a new transaction.
  import { onMount } from "svelte";
  import { api } from "./api";
  import { onBlockChange } from "./live";
  import Icon from "./Icon.svelte";

  type Item = { id: string; type: string; page_id: string; deleted_at: string; title: string; root: { type: string; number: number | null; title: string } };
  const RETENTION_DAYS = 30;
  const KINDS: Record<string, string> = { page: "Note page", document: "Document", quick_note: "Quick note", sheet: "Sheet", map: "Map" };

  let { onclose, onopen }: { onclose: () => void; onopen?: (pageNumber: number) => void } = $props();
  let dialog: HTMLDialogElement;
  let items = $state<Item[] | null>(null);
  let error = $state("");
  let restored = $state<Item | null>(null);
  let busy = $state("");

  const isRoot = (item: Item) => item.id === item.page_id;
  const daysLeft = (item: Item) => Math.max(0, Math.ceil(RETENTION_DAYS - (Date.now() - new Date(item.deleted_at).getTime()) / 86_400_000));
  async function load() {
    try {
      const [blocks, maps] = await Promise.all([api<{ items: Item[] }>("/blocks/trash"), api<{ items: { id: number; title: string; deleted_at: string }[] }>("/schema/trash")]);
      // A map is no block: it is a row of its own, known by its number in Trash.
      items = [...blocks.items, ...maps.items.map(({ id, title, deleted_at }): Item => ({ id: `map/${id}`, type: "map", page_id: `map/${id}`, deleted_at, title, root: { type: "map", number: id, title } }))]
        .sort((a, b) => Date.parse(b.deleted_at) - Date.parse(a.deleted_at));
    } catch (cause) {
      error = (cause as Error).message;
    }
  }

  async function restore(item: Item) {
    busy = item.id;
    try {
      if (item.type === "map") await api("/notes/trash/restore", { items: [{ kind: "map", id: item.root.number }] });
      else await api("/blocks/trash/restore", { id: item.id });
      restored = item;
      error = "";
      await load();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = "";
    }
  }

  onMount(() => {
    dialog.showModal();
    void load();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onBlockChange(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 400);
    });
    return () => { clearTimeout(timer); stop(); };
  });
</script>

<dialog bind:this={dialog} class="workspace-dialog" aria-labelledby="trash-title" {onclose}>
  <header>
    <h2 id="trash-title">Trash</h2>
    <button class="icon-button" onclick={onclose} aria-label="Close Trash"><Icon name="close" size={15} /></button>
  </header>
  {#if error}<p class="problem" role="alert">{error}</p>{/if}
  {#if restored}
    <p class="done" role="status">
      Restored “{restored.title || restored.root.title || "Untitled"}”.
      {#if restored.root.type === "page" && restored.root.number && onopen}
        {@const number = restored.root.number}
        <button class="text-button" onclick={() => onopen?.(number)}>Open page</button>
      {/if}
    </p>
  {/if}
  {#if items && !items.length}
    <p class="muted">Trash is empty.</p>
  {:else if items}
    <ul aria-label="Deleted items">
      {#each items as item (item.id)}
        <li>
          <div>
            <strong>{item.title || (isRoot(item) ? "Untitled" : "Empty block")}</strong>
            <span class="muted">{isRoot(item) ? KINDS[item.root.type] ?? item.root.type : `From “${item.root.title || "Untitled"}”`}</span>
          </div>
          <span class="left">{daysLeft(item) === 1 ? "1 day left" : `${daysLeft(item)} days left`}</span>
          <button class="button" disabled={busy !== ""} onclick={() => void restore(item)} aria-label={`Restore ${item.title || "item"}`}>Restore</button>
        </li>
      {/each}
    </ul>
  {/if}
</dialog>

<style>
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: 14px; min-height: 54px; border-top: 1px solid var(--hairline); }
  li div { flex: 1; display: grid; gap: 2px; min-width: 0; }
  li strong { overflow: hidden; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
  li span { font-size: var(--fs-label); }
  .left { color: var(--subtle); white-space: nowrap; }
  .problem { color: var(--error); }
  .done { display: flex; align-items: center; flex-wrap: wrap; gap: 0 10px; color: var(--muted); }
</style>
