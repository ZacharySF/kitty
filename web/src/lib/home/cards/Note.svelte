<script lang="ts" module>
  /** The words not kept yet: they outlive a visit to another page. */
  const draft = $state({ text: "" });
</script>

<script lang="ts">
  import { createQuickNote, listQuickNotes, noteTitle, type QuickNote } from "../../quickNotes";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** A line to write down before it is gone, and the last ones that were. */
  let { card, rows, revision, onview }: CardProps = $props();
  let error = $state("");
  let notes = $state<QuickNote[]>([]);
  async function load() {
    try {
      notes = (await listQuickNotes()).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      error = "";
    }
    catch (cause) { error = (cause as Error).message; }
  }
  $effect(() => {
    void revision;
    void load();
  });
  /** Keeps the note; the field is free for the next one at once, and gets its words back if this one could not be kept. */
  async function save() {
    const text = draft.text;
    if (!text.trim()) return;
    draft.text = "";
    try {
      await createQuickNote(text, "rose");
      await load();
    } catch (cause) {
      draft.text = [text, draft.text].filter(Boolean).join("\n");
      error = (cause as Error).message;
    }
  }
</script>

<HomeCard {card} {error} onopen={() => onview("quick-notes")}>
  <textarea bind:value={draft.text} placeholder="Write it down…" aria-label="Quick note"
    onkeydown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); void save(); } }}></textarea>
  <ul>
    {#each notes.slice(0, Math.max(0, rows - 3)) as note (note.id)}<li><button type="button" class="name" onclick={() => onview("quick-notes")}>{noteTitle(note.body)}</button></li>{/each}
  </ul>
</HomeCard>

<style>
  textarea {
    flex: 1;
    min-height: 64px;
    resize: none;
  }
</style>
