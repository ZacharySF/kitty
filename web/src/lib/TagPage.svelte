<!-- A tag's page: its blocks (backlinks) and the remaining unlinked mentions with Link all. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { onBlockChange } from "./live";
  import TagEditor from "./TagEditor.svelte";
  import Icon from "./Icon.svelte";
  import { linkAll, listTags, removeTag, tagPage, type TagMode, type TagPageData } from "./tags";
  import { sheetHref } from "./sheets";

  let { tagId, onopen }: { tagId: string; onopen: (page: number, blockId: string) => void } = $props();
  let data = $state<TagPageData | null>(null);
  let globalMode = $state<TagMode>("suggest");
  let error = $state("");
  let notice = $state("");
  let busy = $state(false);
  let editing = $state(false);

  async function load() {
    const id = tagId;
    try {
      const [next, settings] = await Promise.all([tagPage(id), listTags()]);
      if (id !== tagId) return;
      data = next;
      globalMode = settings.mode;
      error = "";
    } catch (cause) {
      if (id === tagId) error = (cause as Error).message;
    }
  }
  async function more() {
    const current = data;
    if (!current || current.next_offset === null) return;
    try {
      const next = await tagPage(current.tag.id, current.next_offset);
      if (data === current) data = { ...next, blocks: [...current.blocks, ...next.blocks] };
    } catch (cause) { error = (cause as Error).message; }
  }

  $effect(() => {
    void tagId;
    data = null;
    editing = false;
    notice = "";
    void load();
  });

  // Every committed change may tag or untag a block: refresh shortly after edits settle.
  onMount(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onBlockChange(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 400);
    });
    return () => { clearTimeout(timer); stop(); };
  });

  async function act(action: () => Promise<unknown>, done: string) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await action();
      notice = done;
      await load();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<section class="tag-page" aria-label="Tag page">
  {#if error}<p role="alert">{error}</p>{/if}
  {#if data}
    {@const tag = data.tag}
    <header><h3>#{tag.name}</h3><button class="icon-button" aria-label="Edit tag" title="Edit tag" aria-expanded={editing} onclick={() => (editing = !editing)}><Icon name="edit" size={14} /></button></header>
    {#if editing}
      <TagEditor {tag} {globalMode} onsaved={() => { editing = false; notice = "Tag saved"; void load(); }} />
    {/if}
    <h4>Tagged blocks <span>{data.count}</span></h4>
    {#each data.blocks as item (item.id)}
      <div class="item">
        {#if item.number !== null && item.page_type === "page"}
          <button class="open" onclick={() => onopen(item.number!, item.id)}><strong>{item.title || "Untitled page"}</strong><span>{item.text}</span></button>
        {:else if item.number !== null && item.page_type === "sheet"}
          <button class="open" onclick={() => (location.hash = sheetHref(item.number!))}><strong>{item.title}</strong><span>{item.text}</span></button>
        {:else}
          <p class="open"><strong>{item.title}</strong><span>{item.text}</span></p>
        {/if}
        {#if !item.inline}
          <button class="icon-button remove" aria-label={`Untag ${item.text.slice(0, 40)}`} title="Remove tag" disabled={busy}
            onclick={() => void act(() => removeTag(item.id, tag.id), "Removed for good")}><Icon name="close" size={13} /></button>
        {/if}
      </div>
    {:else}<p class="empty">None yet</p>{/each}
    {#if data.next_offset !== null}<button class="text-button" onclick={() => void more()}>Show more</button>{/if}
    <h4>Unlinked mentions <span>{data.unlinked_count}</span>
      {#if data.unlinked.length}<button class="text-button link-all" disabled={busy} onclick={() => void act(() => linkAll(tag.id), "Linked every mention")}>Link all</button>{/if}
    </h4>
    {#each data.unlinked as item (item.id)}
      <div class="item">
        <button class="open" onclick={() => item.number !== null && onopen(item.number, item.id)}><strong>{item.title || "Untitled page"}</strong><span>{item.text}</span></button>
      </div>
    {:else}<p class="empty">None</p>{/each}
    {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {:else if !error}<p class="empty" role="status">Loading tag…</p>{/if}
</section>

<style>
  header { display: flex; align-items: center; gap: 4px; margin: 0 32px 8px 0; }
  h3 { margin: 0; font-size: var(--fs-heading); overflow-wrap: anywhere; }
  h4 { display: flex; align-items: center; gap: 6px; min-height: var(--control-h); margin: 14px 0 0; color: var(--muted); font: 600 var(--fs-label) / 1.3 var(--font-ui); }
  h4 span { color: var(--subtle); font-weight: 400; font-variant-numeric: tabular-nums; }
  .link-all { margin-left: auto; font-size: var(--fs-label); }
  .item { display: flex; align-items: flex-start; gap: 6px; border-top: 1px solid var(--hairline); }
  .open { flex: 1; display: grid; gap: 4px; min-width: 0; margin: 0; padding: 9px 0; background: none; color: var(--muted); font: 400 var(--fs-control) / 1.5 var(--font-ui); text-align: left; white-space: pre-wrap; overflow-wrap: anywhere; }
  .open strong { color: var(--ink); font-weight: 500; }
  button.open:hover { color: var(--ink); }
  .remove { margin-top: 4px; opacity: 0; }
  .item:is(:hover, :focus-within) .remove { opacity: 1; }
  @media (hover: none) { .remove { opacity: 1; } }
  .empty, .notice { margin: 4px 0; color: var(--subtle); font-size: var(--fs-label); }
  [role=alert] { color: var(--error); }
</style>
