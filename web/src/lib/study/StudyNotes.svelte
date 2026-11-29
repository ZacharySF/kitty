<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import EmptyState from "../EmptyState.svelte";
  import Select from "../ui/Select.svelte";
  import { createNotePage, setStudyClassFilter, studyClassFilter } from "../noteClasses";
  import type { ClassFilter } from "../noteChords";
  import { createQuickNote, listQuickNotes, noteTitle, popOutQuickNote, type QuickNote } from "../quickNotes";
  import { listSheets, sheetHref, type SheetSummary } from "../sheets";
  import type { Item } from "./types";

  /** Study → Notes: one class's note pages, quick notes and sheets (or all of them, or the unclassed ones),
   *  with a quick-note field that files the note under the selected class. */
  let { subjects }: { subjects: Item[] } = $props();
  type PageRow = { id: number; title: string; updated_at: string; subject_id: number | null };
  let filter = $state<ClassFilter>(studyClassFilter());
  let pages = $state<PageRow[]>([]);
  let quick = $state<QuickNote[]>([]);
  let sheets = $state<SheetSummary[]>([]);
  let draft = $state("");
  let error = $state("");
  let loaded = $state(false);

  const options = $derived([
    { value: "all", label: "All" },
    { value: "none", label: "No class" },
    ...subjects.map(item => ({ value: String(item.id), label: item.name || item.title || "Class", color: item.color ?? undefined })),
  ]);
  const className = (id: number | null) => subjects.find(item => item.id === id)?.name ?? "";
  const when = (stamp: string) => new Date(stamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  async function load() {
    const wanted = filter;
    const query = wanted === "all" ? "" : `?subject_id=${wanted}`;
    try {
      const [listing, notes, allSheets] = await Promise.all([
        api<{ pages: PageRow[] }>(`/notes${query}`),
        listQuickNotes(wanted === "all" ? undefined : wanted),
        // Sheets are their own module: when they cannot load, pages and quick notes still show.
        listSheets(typeof wanted === "number" ? { subjectId: wanted } : {}).catch(() => null),
      ]);
      if (wanted !== filter) return;
      pages = listing.pages;
      quick = notes;
      sheets = !allSheets ? [] : wanted === "none" ? allSheets.filter(sheet => sheet.subject_id === null) : allSheets;
      error = allSheets ? "" : "Sheets could not load.";
    } catch (cause) { error = `${(cause as Error).message} Reload Study to try again.`; }
    finally { loaded = true; }
  }
  function choose(value: string) {
    filter = value === "all" || value === "none" ? value : Number(value);
    setStudyClassFilter(filter);
    void load();
  }
  const selectedClass = $derived(typeof filter === "number" ? filter : null);
  async function addQuick() {
    const body = draft.trim();
    if (!body) return;
    draft = "";
    try { quick = [await createQuickNote(body, "rose", selectedClass), ...quick]; error = ""; }
    catch (cause) { draft = body; error = `${(cause as Error).message} Try adding it again.`; }
  }
  async function newPage() {
    try { window.location.hash = `#notes/${await createNotePage(selectedClass)}`; }
    catch (cause) { error = (cause as Error).message; }
  }
  onMount(() => {
    void load();
    const focus = () => void load();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  });
</script>

<section class="study-notes" aria-label="Class notes">
  <header>
    <Select kind="list" label="Class" value={String(filter)} {options} onchange={choose} />
    <button type="button" onclick={newPage} title="New note page · Ctrl N">New page</button>
  </header>
  <form class="quick-add" onsubmit={event => { event.preventDefault(); void addQuick(); }}>
    <input bind:value={draft} aria-label="Quick note" placeholder={selectedClass === null ? "Quick note…" : `Quick note for ${className(selectedClass)}…`} />
    <button type="submit" disabled={!draft.trim()}>Add</button>
  </form>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if loaded && !pages.length && !quick.length && !sheets.length}
    <EmptyState title="No notes here yet.">Add a quick note above or press Ctrl N.</EmptyState>
  {/if}
  {#if pages.length}
    <h3>Pages</h3>
    <ul>
      {#each pages as page (page.id)}
        <li><a href={`#notes/${page.id}`}>{page.title}</a>{#if filter === "all" && page.subject_id !== null}<span class="class">{className(page.subject_id)}</span>{/if}<time>{when(page.updated_at)}</time></li>
      {/each}
    </ul>
  {/if}
  {#if quick.length}
    <h3>Quick notes</h3>
    <ul>
      {#each quick as note (note.id)}
        <li><button type="button" class="link" onclick={() => popOutQuickNote(note.id)} title="Open in its own window">{noteTitle(note.body)}</button>{#if filter === "all" && note.subject_id !== null}<span class="class">{className(note.subject_id)}</span>{/if}<time>{when(note.updated_at)}</time></li>
      {/each}
    </ul>
  {/if}
  {#if sheets.length}
    <h3>Sheets</h3>
    <ul>
      {#each sheets as sheet (sheet.id)}
        <li><a href={sheetHref(sheet.id)}>{sheet.title}</a>{#if filter === "all" && sheet.subject_id !== null}<span class="class">{className(sheet.subject_id)}</span>{/if}<time>{when(sheet.updated_at)}</time></li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .study-notes { display: grid; gap: 12px; max-width: 720px; }
  header, .quick-add { display: flex; gap: 8px; align-items: center; }
  .quick-add input {
    flex: 1;
    min-height: var(--control-h);
    padding: 0 10px;
    border: 1px solid var(--border);
    border-radius: var(--r-field);
    background: var(--surface);
    color: var(--ink);
    font: var(--fs-control) var(--font-ui);
  }
  button { min-height: var(--control-h); }
  h3 { margin: 8px 0 0; padding-top: 8px; border-top: 1px solid var(--hairline); font: 600 var(--fs-label) var(--font-ui); color: var(--muted); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
  li { display: flex; gap: 10px; align-items: baseline; padding: 4px 0; }
  li > a, .link { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); }
  .link { padding: 0; border: 0; background: none; text-align: left; font: inherit; cursor: pointer; }
  .class { font: var(--fs-label) var(--font-ui); color: var(--muted); }
  time { font: var(--fs-label) var(--font-mono, monospace); color: var(--subtle); }
  .error { margin: 0; color: var(--error); font: var(--fs-label) var(--font-ui); }
</style>
