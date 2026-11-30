<!-- Settings → Tags (Q13): the global mode (Suggest or Always attach), new tags and each tag's keywords. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { Button, Panel } from "@nunera/bracket";
  import Select from "./ui/Select.svelte";
  import TagEditor from "./TagEditor.svelte";
  import { MODE_LABELS, createTag, deleteTag, listTags, parseTerms, setTagMode, type TagMode, type TagsState } from "./tags";

  let tagsState = $state<TagsState | null>(null);
  let error = $state("");
  let notice = $state("");
  let busy = $state(false);
  let open = $state<string | null>(null);
  let name = $state("");
  let keywords = $state("");
  const MODES: TagMode[] = ["suggest", "always"];
  const MODE_HELP = "When a block mentions a tag's name, alias or keyword. Suggest: underline it faintly; Tab or a click attaches it, Esc ignores it. "
    + "Always attach: attach it at once, marked automatic; removing it is remembered. Each tag can override this.";
  const uid = $props.id();

  async function refresh() {
    try { tagsState = await listTags(); error = ""; }
    catch (cause) { error = (cause as Error).message; }
  }
  onMount(() => { void refresh(); });

  async function run(action: () => Promise<unknown>, done: string) {
    if (busy) return;
    busy = true; error = ""; notice = "";
    try { await action(); notice = done; await refresh(); }
    catch (cause) { error = (cause as Error).message; await refresh(); }
    finally { busy = false; }
  }
  function chooseMode(mode: TagMode) {
    const current = tagsState;
    if (!current || current.mode === mode) return;
    void run(() => setTagMode(mode, current.revision), `Tags now ${mode === "always" ? "attach automatically" : "are suggested"}`);
  }
  async function create(event: SubmitEvent) {
    event.preventDefault();
    const title = name.trim();
    if (!title) return;
    await run(async () => {
      const tag = await createTag({ name: title, keywords: parseTerms(keywords) });
      open = tag.id;
    }, `#${title} created`);
    if (!error) { name = ""; keywords = ""; }
  }
  function remove(id: string, title: string) {
    if (!window.confirm(`Move #${title} to Trash? Blocks keep their text; the tag comes back with Trash → Restore.`)) return;
    void run(() => deleteTag(id), `#${title} moved to Trash`);
  }
</script>

<Panel title="Tags" aria-label="Tags">
  {#if tagsState}
    <ul class="rows">
      <li class="set-row">
        <span class="set-label" title={MODE_HELP}>When a keyword appears</span>
        <span class="set-end">
          <Select label="When a keyword appears" kind="segments" value={tagsState.mode} disabled={busy}
            options={MODES.map((mode) => ({ value: mode, label: MODE_LABELS[mode] }))} onchange={(mode) => chooseMode(mode as TagMode)} />
        </span>
      </li>
      <li>
        <form class="set-row" aria-label="New tag" onsubmit={create}>
          <label class="set-label" for={`${uid}-name`}>New tag</label>
          <input id={`${uid}-name`} aria-label="New tag name" placeholder="Name" bind:value={name} maxlength="100" />
          <input aria-label="New tag keywords" placeholder="Keywords, comma-separated" bind:value={keywords} />
          <span class="set-end"><Button size="sm" type="submit" disabled={busy || !name.trim()}>Add tag</Button></span>
        </form>
      </li>
      {#each tagsState.tags as tag (tag.id)}
        <li>
          <div class="set-row" title={`${tag.count} block${tag.count === 1 ? "" : "s"}. ${MODE_LABELS[tag.effective_mode]}${tag.mode ? "" : " (follows the setting)"}.`}>
            <span class="set-label"><button type="button" class="name" aria-expanded={open === tag.id} onclick={() => (open = open === tag.id ? null : tag.id)}>#{tag.name}</button></span>
            <span class="set-desc keywords">{tag.keywords.join(", ")}</span>
            <span class="set-end"><Button size="sm" variant="ghost" disabled={busy} onclick={() => remove(tag.id, tag.name)}>Delete</Button></span>
          </div>
          {#if open === tag.id}
            <div class="editor"><TagEditor {tag} globalMode={tagsState.mode} onsaved={(saved) => { notice = `#${saved.name} saved`; void refresh(); }} /></div>
          {/if}
        </li>
      {:else}<li class="set-row"><span class="set-desc">No tags yet. Writing #name in a note makes one.</span></li>{/each}
    </ul>
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</Panel>

<style>
  ul { list-style: none; }
  .set-row { flex-wrap: wrap; }
  input { flex: 1; min-width: 9rem; height: var(--control-h); font: inherit; padding: 0 8px; }
  .keywords { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
  .name { font: inherit; font-weight: 600; color: var(--accent); background: none; border: 0; padding: 0; cursor: pointer; }
  .editor { padding: 0 0 12px; }
  .bad { color: var(--error); }
</style>
