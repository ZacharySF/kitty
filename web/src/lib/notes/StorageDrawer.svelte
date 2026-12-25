<script lang="ts">
  import { api } from "../api";
  import EditDrawer from "../ui/EditDrawer.svelte";
  import type { NotePreferences } from "./written.svelte";

  /** What AI may read of the notes, and how long files no page uses are kept. */
  let { preferences, onsaved, onclose }: { preferences: NotePreferences; onsaved: () => void; onclose: () => void } = $props();
  // svelte-ignore state_referenced_locally
  let allow = $state(preferences.allow_ai), days = $state(preferences.retention_days);
  let error = $state(""), cleaned = $state("");

  async function save() {
    try {
      await api("/notes/preferences", { revision: preferences.revision, allow_ai: allow, retention_days: Number(days) });
      onsaved();
      onclose();
    } catch (cause) { error = (cause as Error).message; }
  }
  async function cleanup() {
    if (!confirm("Delete unused copies of images and PDFs? Pages, drawings and images in use are kept.")) return;
    try {
      const { removed } = await api<{ removed: number }>("/notes/cleanup", { confirm: true });
      cleaned = `${removed} ${removed === 1 ? "file" : "files"} deleted`;
    } catch (cause) { error = (cause as Error).message; }
  }
</script>

<EditDrawer title="Storage and privacy" {onclose}>
  <label class="check"><input type="checkbox" bind:checked={allow} />Let AI read selected text</label>
  <label class="field">Keep unused images and PDFs (days)<input type="number" min="0" max="3650" bind:value={days} /></label>
  <div class="row"><button class="button" onclick={() => void cleanup()}>Delete unused files</button>{#if cleaned}<span role="status">{cleaned}</span>{/if}</div>
  {#if error}<p role="alert">{error}</p>{/if}
  {#snippet footer()}<button class="button primary" onclick={() => void save()}>Save</button>{/snippet}
</EditDrawer>

<style>
  .check, .row { display: flex; align-items: center; gap: 8px; }
  .field { display: grid; gap: 6px; color: var(--muted); }
  span { color: var(--muted); }
  p { margin: 0; color: var(--error); }
</style>
