<script lang="ts">
  import { onMount } from "svelte";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import { Turns } from "./settings/turns.svelte";
  import Word from "./settings/Word.svelte";
  import { choices, ON_OFF, onOff, words } from "./settings/words";
  import { MODE_LABELS, createTag, deleteTag, listTags, parseTerms, setTagMode, shortTerms, termsText, updateTag, type TagFields, type TagMode, type TagsState } from "./tags";

  /** Settings → Advanced, tags: what a tag's keyword in your notes does, and the tags, each opening to its words. */
  const SHOWN = 6;
  const MODES = (["suggest", "always"] as const).map((value) => ({ value, label: MODE_LABELS[value].toLowerCase() }));
  const MODE = choices<TagMode>(MODES), OWN = choices<"" | TagMode>([{ value: "", label: "the same as every tag" }, ...MODES]);
  const NAME = words({ can: "a name" }), NEW = words({ example: "python", can: "a name" });
  const KEYWORDS = words({ example: "pandas, numpy", empties: true, can: "words with commas between" }), OTHERS = words({ example: "py, python3", empties: true, can: "words with commas between" });
  let tagsState = $state.raw<TagsState | null>(null);
  let open = $state<string | null>(null);
  let all = $state(false);
  const turns = new Turns();
  const load = async () => { tagsState = await listTags(); };
  onMount(() => void turns.run("load", load));
  const run = (action: () => Promise<unknown>) => turns.run("tag", async () => {
    try { await action(); }
    finally { await load(); }
  });
  const save = (id: string, fields: TagFields) => run(() => updateTag(id, fields));
  const create = (name: string) => run(async () => { open = (await createTag({ name })).id; });
</script>

<section class="set-group" aria-label="Tags">
  {#if tagsState}
    {@const tags = tagsState.tags}
    {#if tags.length}<h2>Tags</h2>{/if}
    <Row label="When a tag's keyword appears"><Word value={tagsState.mode} kind={MODE} onchange={(mode) => run(() => setTagMode(mode, tagsState!.revision))} /></Row>
    <ul aria-label="Your tags">
      {#each tags.filter((tag, index) => all || index < SHOWN || tag.id === open) as tag (tag.id)}
        {@const ignored = shortTerms([...tag.keywords, ...tag.aliases, tag.name], tag.short)}
        <li>
          <Row title={`${tag.count} block${tag.count === 1 ? "" : "s"}`}><Act label={`#${tag.name}`} expanded={open === tag.id} onact={() => (open = open === tag.id ? null : tag.id)} />{#if tag.keywords.length}, <span class="is">{termsText(tag.keywords)}</span>{/if}, <Act label="delete" name={`Delete #${tag.name}`} note="It goes to Trash; the blocks keep their text." onact={() => run(() => deleteTag(tag.id))} /></Row>
          {#if open === tag.id}
            <div class="open" role="group" aria-label={`Tag ${tag.name}`}>
              <Row label="Name"><Word value={tag.name} kind={NAME} max={100} onchange={(name) => save(tag.id, { name })} /></Row>
              <Row label="Keywords"><Word value={termsText(tag.keywords)} kind={KEYWORDS} onchange={(typed) => save(tag.id, { keywords: parseTerms(typed) })} /></Row>
              <Row label="Other names"><Word value={termsText(tag.aliases)} kind={OTHERS} onchange={(typed) => save(tag.id, { aliases: parseTerms(typed) })} /></Row>
              <Row label="When its keyword appears"><Word value={tag.mode ?? ""} kind={OWN} onchange={(mode: "" | TagMode) => save(tag.id, { mode: mode || null })} /></Row>
              <Row label="Match words under 3 letters"><Word value={onOff(tag.short)} kind={ON_OFF} onchange={(next) => save(tag.id, { short: next === "on" })} />{#if ignored.length}, <span class="is">too short now: {ignored.join(", ")}</span>{/if}</Row>
            </div>
          {/if}
        </li>
      {/each}
      {#if !all && tags.length > SHOWN}<li><Row><Act label={`all ${tags.length}`} name={`Show all ${tags.length}`} onact={() => (all = true)} /></Row></li>{/if}
    </ul>
    <Row label="New tag"><Word name="New tag name" value="" kind={NEW} max={100} adds onchange={create} /></Row>
  {/if}
  {#if turns.error}<p class="set-note bad" role="alert">{turns.error}</p>{/if}
</section>

<style>
  .open {
    padding-left: 1.5em;
  }
</style>
