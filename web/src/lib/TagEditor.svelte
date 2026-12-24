<!-- One tag's name, keywords, aliases, mode and short-term opt-in (Settings → Advanced and tag pages). -->
<script lang="ts">
  import Select from "./ui/Select.svelte";
  import { MODE_LABELS, parseTerms, shortTerms, termsText, updateTag, type TagMode, type TagRecord } from "./tags";

  let { tag, globalMode, onsaved }: { tag: TagRecord; globalMode: TagMode; onsaved: (tag: TagRecord) => void } = $props();
  let name = $state("");
  let keywords = $state("");
  let aliases = $state("");
  let mode = $state<"" | TagMode>("");
  let short = $state(false);
  let error = $state("");
  let saving = $state(false);
  let loaded = "";

  $effect(() => {
    // Reload the fields when another tag (or a newer save of this one) arrives.
    const key = `${tag.id}:${tag.revision}:${tag.name}:${tag.keywords.join("\u0000")}:${tag.aliases.join("\u0000")}:${tag.mode}:${tag.short}`;
    if (key === loaded) return;
    loaded = key;
    name = tag.name;
    keywords = termsText(tag.keywords);
    aliases = termsText(tag.aliases);
    mode = tag.mode ?? "";
    short = tag.short;
  });

  const ignored = $derived(shortTerms([...parseTerms(keywords), ...parseTerms(aliases), name], short));

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    error = "";
    try {
      onsaved(await updateTag(tag.id, { name, keywords: parseTerms(keywords), aliases: parseTerms(aliases), mode: mode || null, short }));
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      saving = false;
    }
  }
</script>

<form class="tag-editor" aria-label={`Edit tag ${tag.name}`} onsubmit={save}>
  <label>Name<input bind:value={name} maxlength="100" required /></label>
  <label>Keywords<input bind:value={keywords} placeholder="pandas, numpy" /></label>
  <label>Other names<input bind:value={aliases} placeholder="py, python3" /></label>
  <div class="field"><span>When a keyword appears</span><Select label="When a keyword appears" kind="list" bind:value={() => mode, (next) => (mode = next as "" | TagMode)}
    options={[{ value: "", label: `Same as every tag (${MODE_LABELS[globalMode]})` }, { value: "suggest", label: MODE_LABELS.suggest }, { value: "always", label: MODE_LABELS.always }]} /></div>
  <label class="check"><input type="checkbox" bind:checked={short} />Match words under 3 letters</label>
  {#if ignored.length}<p class="muted">Too short to match: {ignored.join(", ")}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div><button class="button" type="submit" disabled={saving}>Save tag</button></div>
</form>

<style>
  .tag-editor { display: grid; gap: 10px; padding-block: 6px 10px; }
  label, .field { display: grid; gap: 5px; color: var(--muted); font-size: var(--fs-label); }
  .check { display: flex; align-items: center; gap: 8px; color: var(--ink); font-size: var(--fs-control); }
  p { margin: 0; font-size: var(--fs-label); }
  .error { color: var(--error); }
</style>
