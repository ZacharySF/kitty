<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import { dayWords } from "../dayWords";
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import { listQuickNotes, noteTitle, type QuickNote } from "../quickNotes";
  import { listSheets, sheetHref, type SheetSummary } from "../sheets";
  import { classWords, subjectOf } from "./planning";
  import type { Workspace } from "./types";

  /** Study's Notes: the chosen class's pages, sheets and quick notes, newest first; one opens in Notes. */
  let { data, subjectId }: { data: Workspace; subjectId: string } = $props();
  type PageRow = { id: number; title: string; snippet?: string; updated_at: string; subject_id: number | null };
  type Row = { href: string; icon: string; title: string; about: string; subject_id: number | null; updated_at: string };

  let pages = $state<PageRow[]>([]);
  let quick = $state<QuickNote[]>([]);
  let sheets = $state<SheetSummary[]>([]);
  let error = $state("");
  let loaded = $state(false);

  /** What a quick note says after the line that names it. */
  const more = (body: string) => body.split("\n").map((line) => line.trim()).filter(Boolean).slice(1).join(" ");
  const rows = $derived<Row[]>([
    ...pages.map((page) => ({ icon: "notes", title: page.title, about: page.snippet ?? "", subject_id: page.subject_id, updated_at: page.updated_at, href: `#notes/${page.id}` })),
    ...sheets.map((sheet) => ({ icon: "sheets", title: sheet.title, about: !sheet.row_count ? "" : `${sheet.row_count} ${sheet.row_count === 1 ? "row" : "rows"}`, subject_id: sheet.subject_id, updated_at: sheet.updated_at, href: sheetHref(sheet.id) })),
    ...quick.map((note) => ({ icon: "quick-notes", title: noteTitle(note.body), about: more(note.body), subject_id: note.subject_id, updated_at: note.updated_at, href: `#quick-notes/${note.id}` })),
  ].filter((row) => !subjectId || String(row.subject_id) === subjectId).sort((a, b) => b.updated_at.localeCompare(a.updated_at)));

  async function load() {
    try {
      const [listing, notes, allSheets] = await Promise.all([
        api<{ pages: PageRow[] }>("/notes"),
        listQuickNotes(),
        // Sheets are a module of their own: when they cannot load, pages and quick notes still show.
        listSheets({}).catch(() => null),
      ]);
      pages = listing.pages;
      quick = notes;
      sheets = allSheets ?? [];
      error = allSheets ? "" : "Sheets could not load.";
    } catch (cause) { error = `${(cause as Error).message} Reload Study to try again.`; }
    finally { loaded = true; }
  }
  onMount(() => {
    void load();
    const focus = () => void load();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  });
</script>

<section class="notes" aria-label="Class notes">
  {#if error}<p role="alert">{error}</p>{/if}
  {#if rows.length}
    <ul aria-label="Notes">
      {#each rows as row (row.href)}
        {@const owner = subjectId ? undefined : subjectOf(data, row.subject_id)}
        <li>
          <a class="choice" href={row.href}>
            <span class="kind"><Icon name={row.icon} size={18} /></span>
            <span class="words"><b>{row.title}</b><small><span>{dayWords(row.updated_at)}</span>{row.about}</small></span>
            {#if owner}<span class="owner"><i style:background={owner.color}></i>{classWords(owner.name ?? "").code}</span>{/if}
          </a>
        </li>
      {/each}
    </ul>
  {:else if loaded && !error}<EmptyState title="No notes yet" level={2} />{/if}
</section>

<style>
  .notes {
    width: min(100%, 860px);
    margin-inline: auto;
    padding: 18px 14px 40px;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  a {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 63px;
    padding: 9px 12px;
    border-radius: var(--r-control);
    color: var(--ink);
    text-decoration: none;
  }
  .kind {
    display: inline-grid;
    color: var(--subtle);
  }
  .words {
    display: grid;
    flex: 1;
    gap: 3px;
    min-width: 0;
  }
  b,
  small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  b {
    font-size: 15px;
    font-weight: 600;
  }
  small {
    color: var(--subtle);
    font-size: 13.5px;
  }
  small span {
    margin-right: 8px;
    color: var(--muted);
  }
  .owner {
    display: flex;
    align-items: center;
    flex: none;
    gap: 7px;
    max-width: 34%;
    overflow: hidden;
    color: var(--muted);
    font-size: 13px;
    white-space: nowrap;
  }
  i {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: min(50%, calc(var(--r-panel) * 99));
  }
  p {
    margin: 0;
    padding: 10px 12px;
    color: var(--error);
  }
</style>
