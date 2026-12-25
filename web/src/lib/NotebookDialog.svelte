<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import type { Folder, Notebook } from "./notes/place";
  import Select from "./ui/Select.svelte";

  /** Name a folder or a notebook and choose the folder it is in; an empty folder can be deleted here. */
  let { kind, id = 0, folder = null, folders, notebooks, onsaved, onclose }: {
    kind: "folder" | "notebook";
    /** The one being changed; 0 makes a new one. */
    id?: number;
    /** Where a new one starts. */
    folder?: number | null;
    folders: Folder[]; notebooks: Notebook[];
    onsaved: (id: number, made: boolean) => void | Promise<void>;
    onclose: () => void;
  } = $props();

  // The dialog is made for one item and closes with it.
  // svelte-ignore state_referenced_locally
  const book = kind === "notebook" ? notebooks.find(item => item.id === id) : undefined;
  // svelte-ignore state_referenced_locally
  const own = kind === "folder" ? folders.find(item => item.id === id) : undefined;
  const item = book ?? own;
  let name = $state(item?.title ?? "");
  // svelte-ignore state_referenced_locally
  let parent = $state(String((item ? book?.folder_id ?? own?.parent_id : folder) ?? ""));
  let error = $state(""), saving = $state(false);
  let dialog: HTMLDialogElement;

  function isWithin(child: number, ancestor: number): boolean {
    const seen = new Set<number>();
    for (let at: number | null = child; at !== null && !seen.has(at); at = folders.find(one => one.id === at)?.parent_id ?? null) {
      if (at === ancestor) return true;
      seen.add(at);
    }
    return false;
  }
  function path(child: number): string {
    const parts: string[] = [], seen = new Set<number>();
    for (let at = folders.find(one => one.id === child); at && !seen.has(at.id); at = folders.find(one => one.id === at!.parent_id)) { seen.add(at.id); parts.unshift(at.title); }
    return parts.join(" / ");
  }
  const options = $derived([{ value: "", label: "None" }, ...folders.filter(one => !own || !isWithin(one.id, own.id)).map(one => ({ value: String(one.id), label: path(one.id) }))]);
  const empty = $derived(!!own && !folders.some(one => one.parent_id === own.id) && !notebooks.some(one => one.folder_id === own.id));

  async function run(action: () => Promise<void>) {
    if (saving) return;
    saving = true;
    error = "";
    try { await action(); onclose(); }
    catch (cause) { error = (cause as Error).message; }
    finally { saving = false; }
  }
  const save = () => run(async () => {
    const where = parent ? Number(parent) : null, route = `/notes/${kind}s${id ? `/${id}` : ""}`, revision = item ? { revision: item.revision } : {};
    const made = kind === "folder"
      ? await api<Folder>(route, { title: name, parent_id: where, ...revision })
      : await api<Notebook>(route, { title: name, folder_id: where, subject: book?.subject ?? "", project: book?.project ?? "", ...revision });
    await onsaved(made.id, !id);
  });
  const remove = () => run(async () => {
    await api(`/notes/folders/${id}/delete`, { revision: own!.revision, confirm: true });
    await onsaved(id, false);
  });
  onMount(() => dialog.showModal());
</script>

<dialog bind:this={dialog} class="workspace-dialog notebook-dialog" aria-labelledby="notebook-dialog-title" {onclose}>
  <header><h2 id="notebook-dialog-title">{item ? "Rename or move" : `New ${kind}`}</h2></header>
  <form onsubmit={event => { event.preventDefault(); void save(); }}>
    <label>Name<input required maxlength="200" bind:value={name} /></label>
    {#if folders.length}<div class="field"><span>Folder</span><Select label="Folder" kind="search" bind:value={parent} {options} /></div>{/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <footer>
      {#if empty}<button type="button" class="button delete" disabled={saving} onclick={() => void remove()}>Delete folder</button>{/if}
      <button type="button" class="button" onclick={onclose}>Cancel</button>
      <button class="button primary" disabled={saving}>{item ? "Save" : "Create"}</button>
    </footer>
  </form>
</dialog>

<style>
  .notebook-dialog { max-width: 400px; }
  .field { display: grid; gap: 6px; color: var(--muted); font-size: var(--fs-control); }
  .error { margin: 0; color: var(--error); }
  footer { margin-top: 4px; }
  .delete { margin-right: auto; color: var(--error); }
</style>
