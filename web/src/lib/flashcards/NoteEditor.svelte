<script lang="ts">
  import { untrack } from "svelte";
  import { api } from "../api";
  import { activeModules } from "../modules.svelte";
  import Popover from "../ui/Popover.svelte";
  import Select from "../ui/Select.svelte";
  import { deckPath } from "./decks";
  import { base64 } from "./files";
  import { basicType } from "./newCard";
  import Related from "./Related.svelte";
  import type { Media, Note, Overview, Reference } from "./types";

  /** Every field of a note, in place of whatever showed its card. `note` null writes a new one of any type. */
  let { note, deckId, overview, dirty = $bindable(false), onsaved, oncancel, onreference }: {
    note: Note | null;
    deckId: number;
    overview: Overview;
    /** Whether something typed is not saved yet. */
    dirty?: boolean;
    onsaved: (id: number) => Promise<void>;
    oncancel: () => void;
    onreference: (reference: Reference) => void;
  } = $props();
  const MAX_MEDIA = 8 * 1024 * 1024;

  // A draft of the note as it was when the editor opened.
  let deck = $state(untrack(() => note?.deck_id ?? deckId));
  let typeId = $state(untrack(() => note?.type_id ?? overview.types.find((item) => item.kind === "cloze")?.id ?? basicType(overview.types)?.id ?? 0));
  let fields = $state<Record<string, string>>(untrack(() => ({ ...note?.fields })));
  let tags = $state(untrack(() => note?.tags.join(" ") ?? ""));
  let busy = $state(false);
  let error = $state("");
  let form = $state<HTMLFormElement>();
  let asked = $state(false);
  /** The field an attachment goes into: the last one typed in. */
  let last = "";
  const type = $derived(overview.types.find((item) => item.id === typeId));
  const text = $derived(Object.values(fields).join("\n"));
  const ready = $derived(!!deck && !!type && !!fields[type.fields[0]]?.trim());

  $effect(() => { form?.querySelector("textarea")?.focus(); });
  const saved = untrack(() => $state.snapshot({ fields, tags }));
  $effect(() => {
    dirty = tags !== saved.tags || Object.keys({ ...fields, ...saved.fields }).some((field) => (fields[field] ?? "") !== (saved.fields[field] ?? ""));
    return () => { dirty = false; };
  });

  async function save() {
    if (busy || !ready || !type) return;
    busy = true;
    error = "";
    try {
      const { note: saved } = await api<{ note: { id: number } }>("/flashcards/note", {
        id: note?.id, revision: note?.revision, deck_id: deck, type_id: type.id, archived: note?.archived || false,
        fields: Object.fromEntries(type.fields.map((field) => [field, fields[field] ?? ""])), tags: tags.split(/\s+/).filter(Boolean),
      });
      await onsaved(saved.id);
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  function insert(media: Pick<Media, "name" | "mime">) {
    if (!type) return;
    const field = type.fields.includes(last) ? last : type.fields[0];
    const tag = media.mime.startsWith("audio/") ? `[sound:${media.name}]` : `<img src="${media.name}">`;
    fields[field] = [fields[field], tag].filter(Boolean).join("\n");
  }
  async function attach(event: Event) {
    const input = event.currentTarget as HTMLInputElement, file = input.files?.[0];
    if (!file) return;
    error = file.size > MAX_MEDIA ? "The file is over 8 MB." : "";
    if (error) return;
    busy = true;
    try {
      await api("/flashcards/media", { name: file.name, data: await base64(file) });
      insert({ name: file.name, mime: file.type });
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; input.value = ""; }
  }

  const escaped = (title: string) => new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const linkable = (reference: Reference) => escaped(reference.title).test(text);
  function link(reference: Reference) {
    const mention = escaped(reference.title);
    const field = Object.keys(fields).find((name) => mention.test(fields[name]));
    if (field) fields[field] = fields[field].replace(mention, (match) => `[[${match}]]`);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Ctrl Enter saves from any field) -->
<form bind:this={form} class="note-editor" aria-label={note ? "Edit card" : "New card"} onsubmit={(event) => { event.preventDefault(); void save(); }}
  onkeydown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save(); } }}>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  <div class="picks">
    <Select label="Deck" kind="search" options={overview.decks.map((item) => ({ value: String(item.id), label: deckPath(item.name) }))} value={String(deck)} onchange={(next) => (deck = Number(next))} />
    <Select label="Card type" kind="list" options={overview.types.map((item) => ({ value: String(item.id), label: item.name }))} value={String(typeId)} onchange={(next) => (typeId = Number(next))} />
  </div>
  {#each type?.fields ?? [] as field (field)}
    <label>{field}<textarea bind:value={fields[field]} rows="3" onfocus={() => (last = field)}
        placeholder={type?.kind === "cloze" && field === type.fields[0] ? "The powerhouse of the cell is the {{c1::mitochondrion}}." : ""}></textarea></label>
  {/each}
  <label>Tags<input bind:value={tags} autocomplete="off" /></label>
  <footer>
    <label class="button file">Attach<input class="sr-only" type="file" aria-label="Attach an image or sound" accept=".png,.jpg,.jpeg,.gif,.webp,.mp3,.ogg,.wav" onchange={attach} disabled={busy} /></label>
    {#if overview.media.length}
      <Popover label="Files" placement="top-start">
        {#snippet trigger(props)}<button type="button" class="button" {...props}>Files</button>{/snippet}
        <ul>{#each overview.media as media (media.name)}<li><button type="button" onclick={() => insert(media)}>{media.name}</button></li>{/each}</ul>
      </Popover>
    {/if}
    <span></span>
    <button type="button" class="button" onclick={oncancel} disabled={busy}>Cancel</button>
    <button type="submit" class="button primary" disabled={busy || !ready}>Save</button>
  </footer>
  {#if activeModules.enabled.includes("workspace")}<details ontoggle={(event) => (asked = event.currentTarget.open)}>
      <summary>Related</summary>
      {#if asked}<Related {text} noteId={note?.id} onopen={onreference} {linkable} onlink={link} />{/if}
    </details>{/if}
</form>

<style>
  .note-editor {
    display: grid;
    align-content: start;
    gap: 14px;
    width: 100%;
  }
  p {
    margin: 0;
  }
  .picks {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .picks > :global(*) {
    min-width: 0;
  }
  label:not(.file) {
    display: grid;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  textarea {
    width: 100%;
    min-height: 74px;
    font-size: var(--fs-subheading);
    resize: vertical;
    field-sizing: content;
  }
  footer {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  footer span {
    flex: 1;
  }
  .file {
    cursor: pointer;
  }
  .file:focus-within {
    outline: 2px solid var(--focus-ring-color, var(--accent));
    outline-offset: 2px;
  }
  details {
    padding-top: 6px;
    border-top: 1px solid var(--hairline);
  }
  ul {
    max-width: 260px;
    max-height: 240px;
    margin: 0;
    padding: 0;
    overflow: auto;
    list-style: none;
  }
  li button {
    width: 100%;
    min-height: var(--control-h);
    padding: 0 9px;
    overflow: hidden;
    border-radius: var(--r-item);
    background: none;
    font-size: var(--fs-control);
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  li button:hover {
    background: var(--wash);
  }
</style>
