<script lang="ts">
  import { api } from "../api";
  import DocumentImport from "../DocumentImport.svelte";
  import EditDrawer from "../ui/EditDrawer.svelte";
  import { awaitImport } from "./importFile";

  /** Files and pasted text become pages; a page file comes back with its drawing and text. */
  let { notebook, onimported, onclose }: { notebook: number; onimported: (page: number) => void; onclose: () => void } = $props();
  let own = $state(true), busy = $state(false), error = $state("");

  async function restore(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || busy) return;
    if (file.size > 20 * 1024 * 1024) { error = "A page file can be 20 MiB at most."; return; }
    busy = true;
    error = "";
    try { onimported((await awaitImport<{ id: number }>(await api("/notes/import", { notebook_id: own ? 0 : notebook, page: JSON.parse(await file.text()) }))).id); }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
</script>

<EditDrawer title="Import" {onclose}>
  <DocumentImport notebookId={notebook} onimport={onimported} />
  <section aria-label="Page file">
    <h3 class="eyebrow">Page file</h3>
    <label class="check"><input type="checkbox" bind:checked={own} disabled={!notebook} />Into its own notebook</label>
    <label class="button file">{busy ? "Restoring…" : "Restore a page file…"}<input type="file" accept="application/json,.json" disabled={busy} onchange={(event) => void restore(event)} /></label>
    {#if error}<p role="alert">{error}</p>{/if}
  </section>
</EditDrawer>

<style>
  section { display: grid; justify-items: start; gap: 12px; padding-top: 14px; border-top: 1px solid var(--hairline); }
  h3, p { margin: 0; }
  .check { display: flex; align-items: center; gap: 8px; }
  .file { position: relative; overflow: hidden; }
  .file input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
  p { color: var(--error); }
</style>
