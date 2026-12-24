<script lang="ts">
  import { api } from "../api";
  import Select from "../ui/Select.svelte";
  import Dialog from "./Dialog.svelte";
  import type { NoteType } from "./types";

  /** Card types: which fields a note has and the cards they make. */
  let { types, onclose, onsaved }: { types: NoteType[]; onclose: () => void; onsaved: () => Promise<void> } = $props();
  const KINDS = [{ value: "template", label: "Custom" }, { value: "basic", label: "Basic" }, { value: "reversed", label: "Reversed" }, { value: "cloze", label: "Cloze" }];

  let chosen = $state("0");
  let name = $state("");
  let kind = $state("template");
  let fields = $state("");
  let templates = $state("");
  let busy = $state(false);
  let error = $state("");
  const type = $derived(types.find((item) => String(item.id) === chosen));

  function pick(id: string) {
    chosen = id;
    const from = types.find((item) => String(item.id) === id);
    name = from?.name ?? "";
    kind = from?.kind ?? "template";
    fields = from?.fields.join(", ") ?? "Front, Back";
    templates = JSON.stringify(from?.templates ?? [{ name: "Card 1", front: "{{Front}}", back: "{{Back}}" }], null, 2);
    error = "";
  }
  pick("0");

  async function save() {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await api("/flashcards/type", {
        id: type?.id, revision: type?.revision, name, kind, fields: fields.split(",").map((item) => item.trim()), templates: JSON.parse(templates),
      });
      await onsaved();
      onclose();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<Dialog title="Card types" {error} {onclose} onsubmit={save}>
  <Select label="Card type" kind="list" options={[{ value: "0", label: "New type" }, ...types.map((item) => ({ value: String(item.id), label: item.name }))]} value={chosen} onchange={pick} />
  <label>Name<input bind:value={name} required /></label>
  <Select label="Kind" options={KINDS} bind:value={kind} />
  <label>Fields<input bind:value={fields} /></label>
  <label>Cards<textarea class="code" bind:value={templates} rows="10" spellcheck="false"></textarea></label>
  {#if type}<p class="muted">A card you remove here loses its review history.</p>{/if}
  {#snippet actions()}<button type="submit" class="button primary" disabled={busy || !name.trim()}>Save</button>{/snippet}
</Dialog>

<style>
  .code {
    font-family: var(--font-code);
    font-size: var(--fs-label);
    resize: vertical;
  }
  p {
    margin: 0;
    font-size: var(--fs-label);
  }
</style>
