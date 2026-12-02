<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import EmptyState from "../EmptyState.svelte";
  import { createNotePage, setStudyClassFilter, studyClassFilter } from "../noteClasses";
  import { createQuickNote, listQuickNotes, noteTitle, popOutQuickNote, type QuickNote } from "../quickNotes";
  import { listSheets, sheetHref, type SheetSummary } from "../sheets";
  import { daysBetween } from "./planning";
  import type { Item } from "./types";

  /** Study → Notes: one notebook cover per class (plus loose notes); opening a cover shows that
   *  class's pages, sheets and quick notes, with a quick-note field that files under it. */
  let { subjects }: { subjects: Item[] } = $props();
  type PageRow = { id: number; title: string; updated_at: string; subject_id: number | null };
  type Book = number | "none";
  type Row = { key: string; kind: "page" | "quick" | "sheet"; title: string; subject_id: number | null; updated_at: string; href?: string; quick?: number };

  const saved = studyClassFilter();
  let open = $state<Book | null>(saved === "all" ? null : saved);
  let pages = $state<PageRow[]>([]);
  let quick = $state<QuickNote[]>([]);
  let sheets = $state<SheetSummary[]>([]);
  let exams = $state<Item[]>([]);
  let error = $state("");
  let loaded = $state(false);
  let draft = $state("");

  const today = () => new Date().toLocaleDateString("sv");
  const when = (stamp: string) => new Date(stamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const className = (id: number | null) => subjects.find(item => item.id === id)?.name || subjects.find(item => item.id === id)?.title || "No class";
  const tone = (id: number | null) => subjects.find(item => item.id === id)?.color || (id === null ? "var(--subtle)" : "var(--accent)");
  const belongs = (book: Book, id: number | null) => (book === "none" ? id === null : id === book);

  const rows = $derived<Row[]>([
    ...pages.map(page => ({ key: `p${page.id}`, kind: "page" as const, title: page.title, subject_id: page.subject_id, updated_at: page.updated_at, href: `#notes/${page.id}` })),
    ...sheets.map(sheet => ({ key: `s${sheet.id}`, kind: "sheet" as const, title: sheet.title, subject_id: sheet.subject_id, updated_at: sheet.updated_at, href: sheetHref(sheet.id) })),
    ...quick.map(note => ({ key: `q${note.id}`, kind: "quick" as const, title: noteTitle(note.body), subject_id: note.subject_id, updated_at: note.updated_at, quick: note.id })),
  ].sort((a, b) => b.updated_at.localeCompare(a.updated_at)));

  /** The class's nearest exam still to come, with days left. */
  function nextExam(id: number | null) {
    if (id === null) return null;
    const now = today();
    const exam = exams.filter(item => item.subject_id === id && item.exam_date && !item.done && item.exam_date >= now)
      .sort((a, b) => a.exam_date!.localeCompare(b.exam_date!))[0];
    return exam ? { title: exam.title || exam.name || "Exam", left: daysBetween(now, exam.exam_date!) } : null;
  }
  const books = $derived([...subjects.map(item => item.id as Book), "none" as const].map(id => {
    const mine = rows.filter(row => belongs(id, row.subject_id));
    const subject = id === "none" ? null : id;
    return {
      id, name: id === "none" ? "No class" : className(subject), tone: tone(subject), exam: nextExam(subject),
      pages: mine.filter(row => row.kind === "page").length, sheets: mine.filter(row => row.kind === "sheet").length,
      quick: mine.filter(row => row.kind === "quick").length, last: mine[0]?.updated_at ?? "",
    };
  }));
  const book = $derived(open === null ? undefined : books.find(item => item.id === open));
  const inside = $derived(book ? rows.filter(row => belongs(book.id, row.subject_id)) : []);
  const classed = $derived(typeof open === "number" ? open : null);
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

  async function load() {
    try {
      const [listing, notes, allSheets, study] = await Promise.all([
        api<{ pages: PageRow[] }>("/notes"),
        listQuickNotes(),
        // Sheets and exams are their own modules: when they cannot load, pages and quick notes still show.
        listSheets({}).catch(() => null),
        api<{ exams?: Item[] }>("/study").catch(() => null),
      ]);
      pages = listing.pages;
      quick = notes;
      sheets = allSheets ?? [];
      exams = study?.exams ?? [];
      error = allSheets ? "" : "Sheets could not load.";
    } catch (cause) { error = `${(cause as Error).message} Reload Study to try again.`; }
    finally { loaded = true; }
  }
  function choose(next: Book | null) {
    open = next;
    setStudyClassFilter(next ?? "all");
  }
  async function addQuick(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.isComposing) return;
    const body = draft.trim();
    if (!body) return;
    event.preventDefault();
    draft = "";
    try { quick = [await createQuickNote(body, "rose", classed), ...quick]; error = ""; }
    catch (cause) { draft = body; error = `${(cause as Error).message} Try adding it again.`; }
  }
  async function newPage() {
    try { window.location.hash = `#notes/${await createNotePage(classed)}`; }
    catch (cause) { error = (cause as Error).message; }
  }
  function back(event: KeyboardEvent) {
    if (event.key !== "Escape" || open === null || event.defaultPrevented) return;
    if ((event.target as HTMLElement | null)?.closest("dialog")) return;
    event.preventDefault();
    choose(null);
  }
  onMount(() => {
    void load();
    const focus = () => void load();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  });
</script>

{#snippet glyph(name: "page" | "quick" | "sheet" | "plus" | "back", size = 14)}
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={{
    page: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5",
    quick: "M5 5h14v10l-4 4H5zM15 19v-4h4M9 9h6M9 12h4",
    sheet: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14",
    plus: "M12 5v14M5 12h14",
    back: "M15 5l-7 7 7 7",
  }[name]} /></svg>
{/snippet}

{#snippet capture(placeholder: string)}
  <label class="capture">
    <span class="lead">{@render glyph("plus")}</span>
    <input bind:value={draft} onkeydown={addQuick} {placeholder} aria-label="Quick note" autocomplete="off" />
    {#if draft.trim()}<kbd title="Save">Enter</kbd>{/if}
  </label>
{/snippet}

{#snippet item(row: Row, withClass: boolean)}
  <li class="row">
    {#if withClass}<span class="dot" style:background={tone(row.subject_id)}></span>{/if}
    {@render glyph(row.kind)}
    {#if row.href}<a class="t" href={row.href}>{row.title}</a>
    {:else}<button type="button" class="t link" onclick={() => popOutQuickNote(row.quick)} title="Open in its own window">{row.title}</button>{/if}
    {#if withClass}<span class="c">{className(row.subject_id)}</span>{/if}
    <time>{when(row.updated_at)}</time>
  </li>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="study-notes" aria-label="Class notes" onkeydown={back}>
  {#if !book}
    <div class="bar">
      {@render capture("Quick note")}
      <button type="button" class="btn" onclick={newPage} title="New note page · Ctrl N">{@render glyph("plus")}New page</button>
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <ul class="covers" aria-label="Notebooks">
      {#each books as cover (cover.id)}
        <li>
          <button type="button" class="cover" style:--tone={cover.tone} onclick={() => choose(cover.id)}
            aria-label={`${cover.name}: ${plural(cover.pages, "page")}, ${plural(cover.quick, "quick note")}${cover.exam ? `, ${cover.exam.title} in ${plural(cover.exam.left, "day")}` : ""}`}>
            <span class="spine"></span>
            <span class="face">
              <span class="name">{cover.name}</span>
              <span class="counts">
                <span>{plural(cover.pages, "page")}</span>
                <span>{plural(cover.quick, "quick note")}</span>
                {#if cover.sheets}<span>{plural(cover.sheets, "sheet")}</span>{/if}
              </span>
              {#if cover.exam}<span class="exam" class:soon={cover.exam.left <= 7}><span class="et">{cover.exam.title}</span><b>{cover.exam.left}d</b></span>{/if}
              {#if cover.last}<time class="last">{when(cover.last)}</time>{/if}
            </span>
          </button>
        </li>
      {/each}
    </ul>
    {#if rows.length}
      <section class="recent" aria-labelledby="notes-recent">
        <h3 id="notes-recent">Recently edited</h3>
        <ul>{#each rows.slice(0, 5) as row (row.key)}{@render item(row, true)}{/each}</ul>
      </section>
    {:else if loaded}
      <EmptyState title="No notes here yet.">Add a quick note above or press Ctrl N.</EmptyState>
    {/if}
  {:else}
    <div class="open" style:--tone={book.tone}>
      <div class="ohead">
        <button type="button" class="back" onclick={() => choose(null)} aria-label="All notebooks" title="All notebooks · Esc">{@render glyph("back", 16)}</button>
        <span class="spine small"></span>
        <h2>{book.name}</h2>
        {#if book.exam}<span class="exam" class:soon={book.exam.left <= 7}><span class="et">{book.exam.title}</span><b>{book.exam.left}d</b></span>{/if}
        <button type="button" class="btn push" onclick={newPage} title="New note page · Ctrl N">{@render glyph("plus")}New page</button>
      </div>
      {@render capture(classed === null ? "Quick note" : `Quick note for ${book.name}`)}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      {#if loaded && !inside.length}
        <EmptyState title="No notes here yet.">Add a quick note above or press Ctrl N.</EmptyState>
      {:else}
        <div class="cols">
          <section aria-labelledby="notes-pages">
            <h3 id="notes-pages">Pages</h3>
            <ul>{#each inside.filter(row => row.kind !== "quick") as row (row.key)}{@render item(row, false)}{/each}</ul>
          </section>
          <section aria-labelledby="notes-quick">
            <h3 id="notes-quick">Quick notes</h3>
            <ul>{#each inside.filter(row => row.kind === "quick") as row (row.key)}{@render item(row, false)}{/each}</ul>
          </section>
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .study-notes { display: grid; gap: 12px; min-width: 0; }
  .bar {
    display: grid;
    grid-template-columns: minmax(0, 520px) auto;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 0 4px;
  }
  .capture {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    max-width: 640px;
    height: var(--control-h);
    padding: 0 8px 0 10px;
    box-sizing: border-box;
    border: 1px solid var(--border);
    border-radius: var(--r-field);
    background: var(--surface);
    color: var(--muted);
    cursor: text;
  }
  .capture:focus-within { outline: var(--focus-ring-width, 2px) solid var(--focus-ring-color, var(--accent)); outline-offset: 1px; }
  .lead { display: inline-grid; color: var(--subtle); }
  .capture input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: var(--fs-control) var(--font-ui);
  }
  .capture input::placeholder { color: var(--subtle); }
  /* The label's ring replaces the field's own. */
  .capture input:focus, .capture input:focus-visible { outline: none; }
  kbd { font: var(--fs-chrome) var(--font-code); color: var(--muted); }
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: var(--control-h);
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: var(--r-control);
    background: var(--surface-raised);
    color: var(--ink);
    font: 500 var(--fs-control) var(--font-ui);
    cursor: pointer;
  }
  .push { margin-left: auto; }
  ul { display: grid; margin: 0; padding: 0; list-style: none; }
  .covers {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
    gap: 16px;
    padding: 8px 0 4px;
  }
  .cover {
    display: flex;
    width: 100%;
    min-height: 220px;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: var(--r-panel, var(--r-menu));
    background: color-mix(in srgb, var(--tone) 10%, var(--surface));
    color: var(--ink);
    text-align: left;
    font: inherit;
    cursor: pointer;
    transition: transform var(--motion-ms) var(--motion-ease);
  }
  .cover:hover { transform: translateY(-2px); }
  .spine { flex: none; width: 10px; background: var(--tone); }
  .spine.small { width: 6px; height: 26px; border-radius: 3px; }
  .face { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 0; padding: 18px 16px 14px; }
  .face .name { font: 600 20px/1.2 var(--font-ui); overflow-wrap: anywhere; }
  .counts { display: grid; gap: 2px; margin-top: 18px; color: var(--muted); font: var(--fs-label) var(--font-code); }
  .exam {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    align-self: flex-start;
    max-width: 100%;
    margin-top: 12px;
    padding: 2px 4px 2px 9px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 7%, transparent);
    color: var(--ink);
    font: var(--fs-label) var(--font-ui);
  }
  .et { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .exam b {
    flex: none;
    padding: 1px 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 10%, transparent);
    font: 600 var(--fs-chrome) var(--font-code);
  }
  .exam.soon b { background: color-mix(in srgb, var(--warning) 30%, transparent); }
  .last { margin-top: auto; color: var(--subtle); font-size: var(--fs-chrome); }
  .recent { display: grid; gap: 6px; margin-top: 10px; max-width: 820px; }
  h3 {
    margin: 0;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--hairline);
    color: var(--muted);
    font: 600 var(--fs-label) var(--font-ui);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 32px;
    padding: 0 6px;
    border-radius: var(--r-item);
    color: var(--ink);
  }
  .row :global(svg) { flex: none; color: var(--subtle); }
  .row:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); text-decoration: none; }
  .link { padding: 0; border: 0; background: none; text-align: left; font: inherit; cursor: pointer; }
  .c { color: var(--muted); font: var(--fs-chrome) var(--font-code); white-space: nowrap; }
  time { color: var(--subtle); font: var(--fs-chrome) var(--font-code); white-space: nowrap; }
  .open { display: grid; gap: 14px; padding-top: 6px; min-width: 0; }
  .ohead { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .ohead h2 { margin: 0; font: 600 20px/1.2 var(--font-ui); }
  .ohead .exam { margin: 0 0 0 6px; }
  .back {
    display: inline-grid;
    place-items: center;
    width: var(--control-h);
    height: var(--control-h);
    padding: 0;
    border: 0;
    border-radius: var(--r-control);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }
  .back:hover { background: color-mix(in srgb, var(--ink) 7%, transparent); }
  .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 16px 32px; }
  .cols section { display: grid; align-content: start; gap: 6px; min-width: 0; }
  .error { margin: 0; color: var(--error); font: var(--fs-label) var(--font-ui); }
  @container study (max-width: 520px) {
    .bar { grid-template-columns: minmax(0, 1fr) auto; }
    .covers { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .cover { min-height: 168px; }
    .face { padding: 14px 12px 12px; }
    .face .name { font-size: var(--fs-control); }
    .counts { margin-top: 10px; }
    .row .c { display: none; }
  }
  @media (max-width: 520px) {
    .covers { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .row .c { display: none; }
  }
  @media (prefers-reduced-motion: reduce) { .cover { transition: none; } .cover:hover { transform: none; } }
  :global(:root[data-motion="reduced"]) .cover { transition: none; }
  :global(:root[data-motion="reduced"]) .cover:hover { transform: none; }
</style>
