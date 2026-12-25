<script lang="ts">
  import { onMount } from "svelte";
  import Select from "./ui/Select.svelte";
  import TagEditor from "./TagEditor.svelte";
  import { MODE_LABELS, createTag, deleteTag, listTags, setTagMode, type TagMode, type TagsState } from "./tags";

  /** Settings → Advanced, tags: what a tag's keyword in your notes does, and the tags, each opening to its keywords. */
  let tagsState = $state<TagsState | null>(null);
  let error = $state("");
  let notice = $state("");
  let busy = $state(false);
  let open = $state<string | null>(null);
  let name = $state("");
  let all = $state(false);
  const SHOWN = 6;
  const MODES: TagMode[] = ["suggest", "always"];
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
      const tag = await createTag({ name: title });
      open = tag.id;
    }, `#${title} created`);
    if (!error) name = "";
  }
  function remove(id: string, title: string) {
    if (!window.confirm(`Move #${title} to Trash? Blocks keep their text; the tag comes back with Trash → Restore.`)) return;
    void run(() => deleteTag(id), `#${title} moved to Trash`);
  }
</script>

<section class="set-group" aria-label="Tags">
  <div class="set-head"><h2>Tags</h2></div>
  {#if tagsState}
    {@const tags = tagsState.tags}
    <div class="set-row">
      <span class="set-label">When a keyword appears</span>
      <span class="set-end">
        <Select label="When a keyword appears" kind="segments" value={tagsState.mode} disabled={busy}
          options={MODES.map((mode) => ({ value: mode, label: MODE_LABELS[mode] }))} onchange={(mode) => chooseMode(mode as TagMode)} />
      </span>
    </div>
    <ul class="rows" aria-label="Your tags">
      {#each tags.filter((tag, index) => all || index < SHOWN || tag.id === open) as tag (tag.id)}
        <li>
          <div class="set-row">
            <button type="button" class="set-label name" aria-expanded={open === tag.id} title={`${tag.count} block${tag.count === 1 ? "" : "s"}`} onclick={() => (open = open === tag.id ? null : tag.id)}>#{tag.name}</button>
            <span class="set-desc">{tag.keywords.join(", ")}</span>
            <span class="set-end"><button type="button" class="text-button" disabled={busy} aria-label={`Delete #${tag.name}`} onclick={() => remove(tag.id, tag.name)}>Delete</button></span>
          </div>
          {#if open === tag.id}
            <div class="editor"><TagEditor {tag} globalMode={tagsState.mode} onsaved={(saved) => { notice = `#${saved.name} saved`; void refresh(); }} /></div>
          {/if}
        </li>
      {/each}
      {#if !all && tags.length > SHOWN}<li class="set-row"><button type="button" class="text-button" onclick={() => (all = true)}>Show all {tags.length}</button></li>{/if}
    </ul>
    <form class="set-row" aria-label="New tag" onsubmit={create}>
      <label class="set-label" for={`${uid}-name`}>New tag</label>
      <span class="set-end">
        <input id={`${uid}-name`} aria-label="New tag name" placeholder="Name" bind:value={name} maxlength="100" />
        <button type="submit" class="button" disabled={busy || !name.trim()}>Add</button>
      </span>
    </form>
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>

<style>
  .name {
    padding: 0;
    background: none;
    font: 500 var(--fs-control) / 1.3 var(--font-ui);
    text-align: left;
  }
  .name:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .editor {
    padding: 0 0 14px;
  }
</style>
