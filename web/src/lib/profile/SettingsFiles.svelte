<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import ConfirmDialog from "../ConfirmDialog.svelte";
  import PageActions from "../PageActions.svelte";
  import Select from "../ui/Select.svelte";
  import { useWorkspaceContext } from "../workspaceContext.svelte";

  /** The job settings no page has a control for (types, sources, the ranking's model and limit), as the files they are. */
  let { onsaved }: { onsaved: () => void } = $props();
  const pane = useWorkspaceContext();
  type File = { version: string; text: string };
  const NAMES: Record<string, string> = { tracks: "Job types", watchlist: "Companies watched", resume_terms: "Resume words", triage: "Ranking", apply: "Filling in forms" };
  let sections = $state<string[]>([]);
  let section = $state("profile");
  let file = $state<File | null>(null);
  let text = $state("");
  let busy = $state(false);
  let error = $state("");
  let dialog: ConfirmDialog;
  const unsaved = $derived(!!file && text !== file.text);
  export const hasUnsavedChanges = () => unsaved;
  $effect(() => {
    pane.setStatus(unsaved ? { state: "unsaved" } : null);
    return () => pane.setStatus(null);
  });
  async function run(work: () => Promise<void>) {
    busy = true;
    error = "";
    try {
      await work();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  const load = (name: string) => run(async () => {
    const next = await api<File>(`/profile/config?section=${name}`);
    [section, file, text] = [name, next, next.text];
  });
  onMount(() => void run(async () => {
    sections = (await api<{ sections: string[] }>("/profile")).sections;
    await load(section);
  }));
  /** Goes on, after asking about edits that would be lost. */
  export function leave(go: () => void) {
    if (unsaved) dialog.ask({ title: "Discard your edits?", confirm: "Discard", run: go });
    else go();
  }
  const choose = (name: string) => { if (name !== section) leave(() => void load(name)); };
  const save = () => run(async () => {
    const next = await api<File>("/profile/config", { section, text, version: file!.version, confirm: true });
    [file, text] = [next, next.text];
    onsaved();
  });
  const label = (name: string) => NAMES[name] ?? name.charAt(0).toUpperCase() + name.slice(1);
</script>

<PageActions>
  <Select label="File" kind="list" value={section} disabled={busy} onchange={choose} options={sections.map((name) => ({ value: name, label: label(name) }))} />
  <button class="button primary" disabled={busy || !unsaved} onclick={save}>Save</button>
</PageActions>
{#if error}<p class="error-banner" role="alert">{error}</p>{/if}
<textarea aria-label={label(section)} bind:value={text} spellcheck="false" disabled={!file}></textarea>
<ConfirmDialog bind:this={dialog} />

<style>
  .error-banner {
    margin: 0 0 12px;
  }
  textarea {
    width: 100%;
    height: 100%;
    min-height: 420px;
    padding: 16px 18px;
    border-radius: var(--r-card);
    font: 13px / 1.65 var(--font-code);
    resize: none;
  }
</style>
