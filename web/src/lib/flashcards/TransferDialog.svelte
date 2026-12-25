<script lang="ts">
  import { api } from "../api";
  import Select, { type SelectOption } from "../ui/Select.svelte";
  import Dialog from "./Dialog.svelte";
  import { deckPath } from "./decks";
  import { base64 } from "./files";
  import { basicType, preselectDeck, rememberedDeck } from "./newCard";
  import type { Overview } from "./types";

  /** Import or export a deck as an Anki package or a table. */
  let { kind, overview, deckId, onclose, onimported }: {
    kind: "import" | "export";
    overview: Overview;
    deckId: number;
    onclose: () => void;
    onimported: (message: string) => Promise<void>;
  } = $props();
  const FORMATS = [{ value: "apkg", label: "Anki" }, { value: "csv", label: "CSV" }, { value: "tsv", label: "TSV" }];
  const ACCEPT: Record<string, string> = { apkg: ".apkg", csv: ".csv", tsv: ".tsv,.txt" };
  const MAX_FILE = 11 * 1024 * 1024;

  let format = $state("apkg");
  let deck = $state(String((() => deckId)()));
  let type = $state(String((() => basicType(overview.types)?.id ?? overview.types[0]?.id ?? 0)()));
  let busy = $state(false);
  let error = $state("");
  const table = $derived(format !== "apkg");
  // A table's rows are cards of one deck; a package brings its own decks.
  const decks = $derived<SelectOption[]>([
    ...(kind === "import" && table ? [] : [{ value: "0", label: kind === "import" ? "The file's own decks" : "All decks" }]),
    ...overview.decks.map((item) => ({ value: String(item.id), label: deckPath(item.name) })),
  ]);
  const fields = $derived(overview.types.find((item) => String(item.id) === type)?.fields.join(", ") ?? "");

  async function importFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    error = file.size > MAX_FILE ? "The file is over 11 MB. Export it in smaller parts." : "";
    if (error) return;
    busy = true;
    try {
      const result = await api<{ imported: number; duplicates?: number; skipped_unsafe_media?: string[]; warning?: string }>("/flashcards/import", {
        format, deck_id: Number(deck), type_id: Number(type), ...(table ? { text: await file.text() } : { data: await base64(file) }),
      });
      await onimported([
        `Imported ${result.imported} ${result.imported === 1 ? "note" : "notes"}.`,
        result.duplicates ? `${result.duplicates} already here.` : "",
        result.warning ?? "",
        result.skipped_unsafe_media?.length ? `Left out unsafe files: ${result.skipped_unsafe_media.join(", ")}.` : "",
      ].filter(Boolean).join(" "));
      onclose();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
      input.value = "";
    }
  }
  async function exportFile() {
    if (busy) return;
    busy = true;
    error = "";
    try {
      const file = await api<{ data: string; mime: string; filename: string }>("/flashcards/export", { format, deck_id: Number(deck) });
      const bytes = Uint8Array.from(atob(file.data), (letter) => letter.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
      Object.assign(document.createElement("a"), { href: url, download: file.filename }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onclose();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<Dialog title={kind === "import" ? "Import cards" : "Export cards"} {error} {onclose} onsubmit={kind === "export" ? exportFile : undefined}>
  <div class="row"><span>Format</span><Select label="Format" options={FORMATS} bind:value={format} onchange={(next) => { if (next !== "apkg" && kind === "import" && deck === "0") deck = String(preselectDeck(overview.decks, deckId, rememberedDeck())); }} /></div>
  <div class="row"><span>Deck</span><Select label="Deck" kind="search" options={decks} bind:value={deck} /></div>
  {#if table}
    <div class="row"><span>Card type</span><Select label="Card type" kind="list" options={overview.types.map((item) => ({ value: String(item.id), label: item.name }))} bind:value={type} /></div>
    <p class="muted">Columns: {fields}, Tags</p>
  {/if}
  {#snippet actions()}
    {#if kind === "export"}<button type="submit" class="button primary" disabled={busy}>Export</button>
    {:else}<label class="button primary file" class:busy>{busy ? "Importing…" : "Choose a file"}<input class="sr-only" type="file" accept={ACCEPT[format]} disabled={busy} onchange={importFile} /></label>{/if}
  {/snippet}
</Dialog>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-width: 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .row > :global(:last-child) {
    max-width: 70%;
  }
  p {
    margin: 0;
    font-size: var(--fs-label);
  }
  .file {
    cursor: pointer;
  }
  .file:focus-within {
    outline: 2px solid var(--focus-ring-color, var(--accent));
    outline-offset: 2px;
  }
</style>
