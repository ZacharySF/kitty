<script lang="ts">
  import { onMount, untrack } from "svelte";
  import EmptyState from "./EmptyState.svelte";
  import Icon from "./Icon.svelte";
  import Loader from "./Loader.svelte";
  import { api, dateLabel } from "./api";
  import { onBlockChange } from "./live";
  import OverflowMenu from "./ui/OverflowMenu.svelte";
  import QuickAdd from "./ui/QuickAdd.svelte";
  import Select, { type SelectOption } from "./ui/Select.svelte";
  import { useWorkspaceContext } from "./workspaceContext.svelte";
  import SheetGrid from "./sheets/SheetGrid.svelte";
  import SheetImport from "./sheets/SheetImport.svelte";
  import {
    MAX_TITLE, createSheet, filterSheets, getSheet, listSheets, listTemplates, setupQuant, sheetFromHash, sheetHref,
    type Sheet, type SheetSummary, type SheetTemplate,
  } from "./sheets";

  /**
   * Sheets: typed spreadsheets filed under Study classes. The list (filtered by class), and
   * `#sheets/<number>` opens one sheet in the grid; the list's link clears it again.
   */
  type Subject = { id: number; name: string; color?: string };
  const pane = useWorkspaceContext();
  let sheets = $state<SheetSummary[] | null>(null);
  let subjects = $state<Subject[]>([]);
  let templates = $state<SheetTemplate[]>([]);
  let filter = $state("all");
  let selected = $state<number | null>(untrack(() => (pane.active ? sheetFromHash(location.hash) : null)));
  let open = $state<Sheet | null>(null);
  let error = $state("");
  let importing = $state(false);
  let busy = $state(false);
  let newTemplate = $state("blank");
  let newClass = $state("none");

  const classOptions = $derived<SelectOption[]>([
    { value: "none", label: "No class" },
    ...subjects.map(subject => ({ value: String(subject.id), label: subject.name, color: subject.color })),
  ]);
  const filterOptions = $derived<SelectOption[]>([{ value: "all", label: "All classes" }, ...classOptions]);
  const templateOptions = $derived<SelectOption[]>([
    { value: "blank", label: "Blank" },
    ...templates.map(template => ({ value: template.id, label: template.name })),
  ]);
  const shown = $derived(sheets ? filterSheets(sheets, filter === "all" ? null : filter === "none" ? "none" : Number(filter)) : []);
  const hasQuant = $derived(Boolean(sheets?.some(sheet => sheet.template === "tricks" && sheet.subject?.toLowerCase() === "quant")));
  const filterClass = $derived(filter === "all" ? "none" : filter);

  async function refresh() {
    try {
      sheets = await listSheets();
      error = "";
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  async function loadClasses() {
    try {
      subjects = (await api<{ subjects: Subject[] }>("/study")).subjects;
    } catch {
      // The class pickers offer "No class" alone; sheets still open and save.
    }
  }

  /** Shows one sheet (null: the list), fetching it. */
  async function show(id: number | null) {
    selected = id;
    open = null;
    error = "";
    if (id === null) return void refresh();
    try {
      const sheet = await getSheet(id);
      if (selected === id) open = sheet;
    } catch (cause) {
      if (selected === id) error = (cause as Error).message;
    }
  }
  /** Shows a sheet this view already has (just created, imported or set up) and records its route. */
  function showSheet(sheet: Sheet) {
    if (pane.active) history.pushState({ ...history.state }, "", sheetHref(sheet.id));
    selected = sheet.id;
    open = sheet;
    error = "";
  }
  function follow() {
    if (!pane.active) return;
    const id = sheetFromHash(location.hash);
    if (id !== selected) void show(id);
  }

  async function create(title: string) {
    if (title.length > MAX_TITLE) {
      error = `Sheet titles are limited to ${MAX_TITLE} characters`;
      return false;
    }
    try {
      showSheet(await createSheet({
        title,
        subjectId: newClass === "none" ? null : Number(newClass),
        template: newTemplate === "blank" ? undefined : newTemplate,
      }));
      newTemplate = "blank";
    } catch (cause) {
      error = (cause as Error).message;
      return false;
    }
  }

  async function quant() {
    busy = true;
    try {
      const result = await setupQuant();
      if (result.created_subject) void loadClasses();
      showSheet(result.sheet);
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  function imported(sheet: Sheet) {
    importing = false;
    showSheet(sheet);
  }

  function deleted() {
    if (pane.active) history.pushState({ ...history.state }, "", "#sheets");
    void show(null);
  }

  onMount(() => {
    void (selected === null ? refresh() : show(selected));
    void loadClasses();
    listTemplates().then(found => (templates = found), () => {});
    window.addEventListener("hashchange", follow);
    window.addEventListener("popstate", follow);
    const stopLive = onBlockChange(change => {
      if (selected === null && (!change || change.root?.type === "sheet")) void refresh();
    });
    return () => {
      window.removeEventListener("hashchange", follow);
      window.removeEventListener("popstate", follow);
      stopLive();
    };
  });
</script>

{#if selected !== null}
  {#if open}
    {#key open.id}
      <SheetGrid sheet={open} classes={classOptions} ondeleted={deleted} />
    {/key}
  {:else if error}
    <section class="sheets" aria-label="Sheet">
      <a class="back" href="#sheets"><Icon name="arrow" size={13} />Sheets</a>
      <p class="error-banner" role="alert">{error} <button type="button" class="button" onclick={() => void show(selected)}>Try again</button></p>
    </section>
  {:else}
    <Loader kind="view" label="Opening the sheet…" />
  {/if}
{:else}
  <section class="sheets" aria-labelledby="sheets-title">
    <header class="head">
      <h1 id="sheets-title">Sheets</h1>
      <div class="actions">
        <div class="filter">
          <Select label="Class" kind="list" options={filterOptions} bind:value={filter}
            onchange={(value) => (newClass = value === "all" ? "none" : value)} />
        </div>
        {#if sheets && !hasQuant}
          <button type="button" class="pill" disabled={busy} onclick={() => void quant()}>Set up Quant tricks log</button>
        {/if}
        <QuickAdd label="New sheet" placeholder="Sheet title" onsave={create}>
          {#snippet chips()}
            <Select label="Template" options={templateOptions} bind:value={newTemplate} />
            <Select label="Class" kind="list" options={classOptions} bind:value={newClass} />
          {/snippet}
        </QuickAdd>
        <OverflowMenu label="Sheets actions" items={[{ label: "Import CSV or XLSX…", onselect: () => (importing = true) }]} />
      </div>
    </header>

    {#if error}<p class="error-banner" role="alert">{error} <button type="button" class="button" onclick={() => void refresh()}>Try again</button></p>{/if}

    {#if !sheets}
      {#if !error}<Loader label="Loading sheets…" />{/if}
    {:else if !sheets.length}
      <EmptyState title="No sheets yet">
        <p>Track problems, grades or reading lists in typed columns.</p>
        {#snippet actions()}
          <button type="button" class="pill" disabled={busy} onclick={() => void quant()}>Set up Quant tricks log</button>
          <button type="button" class="pill" onclick={() => (importing = true)}>Import CSV or XLSX</button>
        {/snippet}
      </EmptyState>
    {:else if !shown.length}
      <p class="empty">No sheets in this class.</p>
    {:else}
      <ul class="list" aria-label="Sheets">
        {#each shown as sheet (sheet.id)}
          <li>
            <a href={sheetHref(sheet.id)}>
              <b>{sheet.title}</b>
              <span class="class">{sheet.subject ?? "No class"}</span>
              <span class="count">{sheet.row_count} {sheet.row_count === 1 ? "row" : "rows"}</span>
              <time datetime={sheet.updated_at}>{dateLabel(sheet.updated_at)}</time>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if importing}
  <SheetImport classes={classOptions} subject={filterClass} onimported={imported} onclose={() => (importing = false)} />
{/if}

<style>
  .sheets {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-width: 0;
    padding-bottom: 40px;
  }
  .head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
  }
  .head h1 {
    margin: 4px 0 0;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .filter {
    min-width: 150px;
  }
  .back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 24px;
    width: fit-content;
    color: var(--muted);
    font-size: var(--fs-label);
    font-weight: 600;
    text-decoration: none;
  }
  .back :global(svg) {
    transform: scaleX(-1);
  }
  .error-banner {
    margin: 0;
  }
  .empty {
    margin: 0;
    color: var(--muted);
  }
  .list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--hairline);
  }
  .list li {
    border-bottom: 1px solid var(--hairline);
  }
  .list a {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 180px) 80px 110px;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 6px 8px;
    color: var(--ink);
    text-decoration: none;
  }
  .list a:hover {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }
  .list b {
    overflow: hidden;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .class {
    overflow: hidden;
    color: var(--muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .count,
  time {
    color: var(--muted);
    font-family: var(--font-code);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  @media (max-width: 640px) {
    .list a {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .class,
    time {
      display: none;
    }
  }
</style>
