<script lang="ts">
  import type { Desk } from "./desk.svelte";
  import Field from "./Field.svelte";
  import type { Doc } from "./types";

  /** The name and the ways to reach the person. A contact left empty goes away. */
  let { desk, doc }: { desk: Desk; doc: Doc } = $props();
  const open = $derived(desk.sel?.kind === "top");
</script>

<div class="top part" class:open>
  {#if open}
    <Field label="Name" value={doc.name} waiting={desk.waiting(doc.top.name)} ontext={(text) => { if (text.trim()) desk.write(doc.top.name, text); }} ondone={() => desk.select(null)} />
    {#each doc.contact as item, i (i)}
      <Field label="" name={`Contact ${i + 1}`} value={item.text} waiting={desk.waiting(item.at)} ontext={(text) => { if (text.trim()) desk.write(item.at, text); }} ondone={() => desk.select(null)}
        onblur={(event) => { if (!event.currentTarget.value.trim()) void desk.step({ do: "remove", at: [...doc.top.contact, i] }); }} />
    {/each}
    {#key doc.contact.length}
      <Field label="" name="Add contact" value="" late placeholder="Email, phone, link or city" ontext={(text) => void desk.step({ do: "insert", at: doc.top.contact, index: doc.contact.length, value: text.trim() })} />
    {/key}
  {:else}
    <button type="button" class="say" onclick={() => desk.select({ kind: "top", id: "top" })}><b>{doc.name}</b> {doc.contact.map((item) => item.text).join(" | ") || "Add how to reach you"}</button>
  {/if}
</div>

<style>
  .top {
    color: var(--muted);
  }
  .open {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 12px;
  }
  .open > :global(:first-child) {
    grid-column: 1 / -1;
  }
  b {
    margin-right: 4px;
    color: var(--ink);
    font-weight: 600;
  }
</style>
