<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import Icon from "../Icon.svelte";
  import { onBlockChange } from "../live";
  import { isConflict } from "../quickNotes";
  import { useFocus } from "../rika/focus.svelte";
  import SidePanel from "../SidePanel.svelte";
  import { togglePanelFullscreen } from "../panelFullscreen";
  import OverflowMenu, { type OverflowItem } from "../ui/OverflowMenu.svelte";
  import QuickAdd from "../ui/QuickAdd.svelte";
  import Select, { type SelectOption } from "../ui/Select.svelte";
  import { toneOf } from "../ui/tile";
  import { usePageMenu, useWorkspaceContext } from "../workspaceContext.svelte";
  import ColumnDrawer from "./ColumnDrawer.svelte";
  import {
    COLUMN_TYPES, MAX_COLUMNS, MAX_NAME, MAX_TITLE, TYPE_LABELS,
    addColumn, addRow, cellText, deleteColumn, deleteRow, exportSheet, getSheet, gridKey, moveCell, moveColumn, moveRow,
    nextSort, parseCell, retryPlan, saveColumn, saveRow, saveSheet, sortRows,
    type CellPos, type GridMove, type Sheet, type SheetCell, type SheetColumn, type SheetColumnType, type SortState, type UnsavedEdits,
  } from "../sheets";

  /**
   * One sheet: its name, then the grid. The active cell is a read-only field, so
   * keys go to the grid rather than to the app's single-letter shortcuts; typing or Enter
   * edits it. Every write names the revision it was read at and the returned sheet replaces
   * the local one; a 409 means another window changed it first.
   */
  let { sheet: initial, classes, made, starts, onchanged, error = "" }: {
    sheet: Sheet;
    /** Class choices: "none" and subject IDs as strings. */
    classes: SelectOption[];
    /** Just made: its name is ready to be typed. */
    made: boolean;
    /** Menu items that start another sheet. */
    starts: OverflowItem[];
    onchanged: () => void;
    /** What went wrong starting another one. */
    error?: string;
  } = $props();

  const pane = useWorkspaceContext();
  // The sheet as opened; every write and reload replaces it (the view is keyed by sheet).
  let sheet = $state<Sheet>(untrack(() => initial));
  let sort = $state<SortState>(null);
  let active = $state<CellPos>({ row: 0, col: 0 });
  let editing = $state<{ row: string; column: string; draft: string } | null>(null);
  /** What a cell shows while its save is in flight, by `row:column`. */
  let saving = $state<Record<string, string>>({});
  /** Typed values a failed or refused save could not store, kept (and shown) until saved again or discarded. */
  let unsaved = $state<UnsavedEdits>({});
  const unsavedCount = $derived(Object.keys(unsaved).length);
  let cellError = $state("");
  let failure = $state("");
  let conflict = $state(false);
  let pending = $state(0);
  let drawer = $state<"details" | { column: string } | null>(null);
  let drawerError = $state("");
  let newColumnType = $state<string>("text");
  let classDraft = $state("none");
  let grid = $state<HTMLElement>();
  let rowMenu = $state(false);
  let queue: Promise<unknown> = Promise.resolve();

  const rows = $derived(sortRows(sheet.rows, sheet.columns, sort));
  const cell = $derived({
    row: Math.min(Math.max(active.row, 0), Math.max(rows.length - 1, 0)),
    col: Math.min(Math.max(active.col, 0), Math.max(sheet.columns.length - 1, 0)),
  });
  const activeRow = $derived(rows[cell.row]);
  const classValue = $derived(sheet.subject_id === null ? "none" : String(sheet.subject_id));
  const typeOptions = COLUMN_TYPES.map(value => ({ value, label: TYPE_LABELS[value] }));
  const drawnColumn = $derived.by(() => {
    const open = drawer;
    return open && open !== "details" ? sheet.columns.find(column => column.id === open.column) : undefined;
  });

  useFocus(() => ({ kind: "sheet", id: sheet.id, title: sheet.title, detail: sheet.subject ?? undefined }));
  $effect(() => {
    pane.setStatus(failure ? { state: "failed", detail: failure }
      : pending > 0 ? { state: "unsaved", detail: "Saving…" }
      : unsavedCount ? { state: "unsaved", detail: `${unsavedCount} unsaved ${unsavedCount === 1 ? "edit" : "edits"}` }
      : { state: "saved" });
    return () => pane.setStatus(null);
  });
  /** Runs writes one after another, each against the sheet the previous one returned. */
  function change(run: (current: Sheet) => Promise<Sheet>): Promise<boolean> {
    pending += 1;
    const done = queue.then(async () => {
      if (conflict) return false;
      try {
        sheet = await run(sheet);
        failure = "";
        onchanged();
        return true;
      } catch (cause) {
        if (isConflict(cause)) conflict = true;
        else failure = (cause as Error).message;
        return false;
      } finally {
        pending -= 1;
      }
    });
    queue = done;
    return done;
  }

  export async function flush(): Promise<boolean> {
    await commit();
    await queue;
    return !hasUnsavedChanges();
  }
  export function hasUnsavedChanges(): boolean {
    return Boolean(editing || pending || unsavedCount);
  }

  async function reload() {
    try {
      sheet = await getSheet(sheet.id);
      conflict = false;
      failure = "";
    } catch (cause) {
      failure = (cause as Error).message;
    }
  }

  onMount(() =>
    // Edits from another window or from Rika arrive live; this window's own writes already landed.
    onBlockChange(event => {
      if (event && (event.root?.type !== "sheet" || event.root.number !== sheet.id)) return;
      const revision = event?.ops.map(op => (op.op === "set" ? op.props?.revision : undefined)).find(value => typeof value === "number");
      if (pending || (typeof revision === "number" && revision <= sheet.revision)) return;
      void getSheet(sheet.id).then(fresh => { if (!pending && fresh.revision > sheet.revision) { sheet = fresh; conflict = false; } }, () => {});
    }),
  );

  // ------------------------------------------------------------------ cells

  const key = (row: string, column: string) => `${row}:${column}`;

  async function focusActive(caretAtEnd = false) {
    await tick();
    const input = grid?.querySelector<HTMLInputElement>("[data-active-cell]");
    if (!input) return;
    input.focus();
    input.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (caretAtEnd && input.type !== "date") input.setSelectionRange(input.value.length, input.value.length);
  }

  function startEdit(text?: string) {
    const column = sheet.columns[cell.col];
    if (!activeRow || !column) return;
    const kept = unsaved[key(activeRow.id, column.id)]?.draft;
    editing = { row: activeRow.id, column: column.id, draft: text ?? kept ?? cellText(activeRow.cells[column.id]) };
    cellError = "";
    void focusActive(true);
  }

  function go(move: GridMove) {
    const next = moveCell(cell, move, rows.length, sheet.columns.length);
    if (next) active = next;
    void focusActive();
  }

  async function commit(move?: GridMove) {
    const target = editing;
    if (!target) return;
    const column = sheet.columns.find(item => item.id === target.column);
    const row = sheet.rows.find(item => item.id === target.row);
    if (!column || !row) {
      editing = null;
      return;
    }
    const parsed = parseCell(column, target.draft);
    if ("error" in parsed) {
      cellError = parsed.error;
      return;
    }
    editing = null;
    cellError = "";
    if (move) go(move);
    const before: SheetCell | null = row.cells[column.id] ?? null;
    const shown = key(row.id, column.id);
    if (parsed.value === before) return forget(shown);
    saving = { ...saving, [shown]: cellText(parsed.value) };
    const saved = await change(current => saveRow(current, row.id, { [column.id]: parsed.value }));
    const { [shown]: _, ...rest } = saving;
    saving = rest;
    if (saved) forget(shown);
    else unsaved = { ...unsaved, [shown]: { row: row.id, column: column.id, draft: target.draft } };
  }

  function forget(shown: string) {
    if (!(shown in unsaved)) return;
    const { [shown]: _, ...rest } = unsaved;
    unsaved = rest;
  }

  /** Saves the kept drafts against the sheet as now read; ones that no longer fit stay, with the reason. */
  async function retryUnsaved() {
    const plan = retryPlan(unsaved, sheet);
    for (const edit of plan.apply) {
      if (await change(current => saveRow(current, edit.row, { [edit.column]: edit.value }))) forget(edit.key);
    }
    if (plan.stuck.length && !conflict)
      failure = `${plan.stuck.length} unsaved ${plan.stuck.length === 1 ? "edit" : "edits"} could not be saved: ${plan.stuck.map(item => `“${item.draft}” (${item.reason})`).join(", ")}`;
  }

  function discardUnsaved() {
    if (window.confirm(`Discard ${unsavedCount} unsaved ${unsavedCount === 1 ? "edit" : "edits"}?`)) discard();
  }
  export function discard() {
    editing = null;
    unsaved = {};
    failure = "";
  }

  function cancel() {
    editing = null;
    cellError = "";
    void focusActive();
  }

  function clearCell() {
    const column = sheet.columns[cell.col];
    if (!activeRow || !column || activeRow.cells[column.id] === undefined) return;
    const row = activeRow.id;
    void change(current => saveRow(current, row, { [column.id]: null }));
  }

  function navKey(event: KeyboardEvent) {
    const action = gridKey(event);
    if (!action) return;
    if ("move" in action) {
      if (!moveCell(cell, action.move, rows.length, sheet.columns.length)) return;
      event.preventDefault();
      go(action.move);
    } else if ("edit" in action) {
      event.preventDefault();
      startEdit();
    } else if ("type" in action) {
      event.preventDefault();
      startEdit(sheet.columns[cell.col]?.type === "date" ? undefined : action.type);
    } else {
      event.preventDefault();
      clearCell();
    }
  }

  function editKey(event: KeyboardEvent) {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    } else if (event.key === "Enter") {
      event.preventDefault();
      void commit(event.shiftKey ? "Shift+Enter" : "Enter");
    } else if (event.key === "Tab") {
      event.preventDefault();
      void commit(event.shiftKey ? "Shift+Tab" : "Tab");
    }
  }

  // ------------------------------------------------------------------ rows

  async function newRow() {
    const before = new Set(sheet.rows.map(row => row.id));
    if (!(await change(current => addRow(current)))) return;
    const index = rows.findIndex(row => !before.has(row.id));
    active = { row: index < 0 ? rows.length - 1 : index, col: 0 };
    void focusActive();
  }

  async function removeRow() {
    const row = activeRow;
    if (!row) return;
    if (await change(current => deleteRow(current, row.id))) void focusActive();
  }

  async function shiftRow(step: -1 | 1) {
    const index = sheet.rows.findIndex(row => row.id === activeRow?.id);
    if (index < 0 || sort) return;
    const target = index + step;
    if (target < 0 || target >= sheet.rows.length) return;
    const after = step < 0 ? (target > 0 ? sheet.rows[target - 1].id : null) : sheet.rows[target].id;
    const id = sheet.rows[index].id;
    if (await change(current => moveRow(current, id, after))) {
      active = { row: target, col: cell.col };
      void focusActive();
    }
  }

  // ------------------------------------------------------------------ columns

  async function newColumn(name: string) {
    if (name.length > MAX_NAME) {
      failure = `Column names are limited to ${MAX_NAME} characters`;
      return false;
    }
    const added = await change(current => addColumn(current, { name, type: newColumnType as SheetColumnType }));
    if (added) newColumnType = "text";
    return added;
  }

  async function shiftColumn(column: SheetColumn, step: -1 | 1) {
    const index = sheet.columns.findIndex(item => item.id === column.id);
    const target = index + step;
    if (index < 0 || target < 0 || target >= sheet.columns.length) return;
    const after = step < 0 ? (target > 0 ? sheet.columns[target - 1].id : null) : sheet.columns[target].id;
    if (await change(current => moveColumn(current, column.id, after))) active = { row: cell.row, col: target };
  }

  async function removeColumn(column: SheetColumn) {
    if (!window.confirm(`Delete the column “${column.name}” and every cell in it?`)) return;
    if (await change(current => deleteColumn(current, column.id))) {
      if (drawer && drawer !== "details") drawer = null;
      if (sort?.column === column.id) sort = null;
    }
  }

  async function editColumn(column: SheetColumn, patch: { name?: string; type?: SheetColumnType; default?: "today" | null }) {
    drawerError = "";
    const before = failure;
    if (await change(current => saveColumn(current, column.id, patch))) drawer = null;
    else if (!conflict) {
      drawerError = failure;
      failure = before;
    }
  }

  function columnItems(column: SheetColumn, index: number): OverflowItem[] {
    return [
      { label: "Edit column…", onselect: () => openColumn(column) },
      { label: "Move left", disabled: index === 0, onselect: () => void shiftColumn(column, -1) },
      { label: "Move right", disabled: index === sheet.columns.length - 1, onselect: () => void shiftColumn(column, 1) },
      { separator: true },
      { label: "Delete column", danger: true, disabled: sheet.columns.length === 1, onselect: () => void removeColumn(column) },
    ];
  }

  function openColumn(column: SheetColumn) {
    drawerError = "";
    drawer = { column: column.id };
  }

  // ------------------------------------------------------------------ the sheet

  function openDetails() {
    classDraft = classValue;
    drawerError = "";
    drawer = "details";
  }

  async function saveDetails(event: SubmitEvent) {
    event.preventDefault();
    if (classDraft === classValue) {
      drawer = null;
      return;
    }
    const before = failure;
    if (await change(current => saveSheet(current, { subjectId: classDraft === "none" ? null : Number(classDraft) }))) drawer = null;
    else if (!conflict) {
      drawerError = failure;
      failure = before;
    }
  }

  /** The name saves when it is left; an empty one goes back to what it was. */
  function rename(event: Event & { currentTarget: HTMLInputElement }) {
    const title = event.currentTarget.value.trim();
    if (!title) event.currentTarget.value = sheet.title;
    else if (title !== sheet.title) void change(current => saveSheet(current, { title }));
  }
  function nameKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (event.key === "Escape") event.currentTarget.value = sheet.title;
    else if (event.key !== "Enter") return;
    event.preventDefault();
    event.currentTarget.blur();
    void focusActive();
  }
  /** A sheet just made is named first. */
  function named(node: HTMLInputElement) {
    if (made) node.select();
  }

  async function download(format: "csv" | "xlsx") {
    try {
      await exportSheet(sheet, format);
    } catch (cause) {
      failure = (cause as Error).message;
    }
  }

  usePageMenu(() => [
    { label: "Class…", onselect: openDetails },
    { label: "Export CSV", onselect: () => void download("csv") },
    { label: "Export XLSX", onselect: () => void download("xlsx") },
    { label: "Full screen", kbd: "Ctrl F", onselect: () => grid && togglePanelFullscreen(grid) },
    { separator: true },
    ...starts,
  ]);
  const rowItems = $derived<OverflowItem[]>([
    { label: "Insert row below", onselect: () => void insertBelow() },
    { label: "Move up", disabled: Boolean(sort) || cell.row === 0, onselect: () => void shiftRow(-1) },
    { label: "Move down", disabled: Boolean(sort) || cell.row >= rows.length - 1, onselect: () => void shiftRow(1) },
    { separator: true },
    { label: "Delete row", danger: true, onselect: () => void removeRow() },
  ]);
  /** A row's number selects it and opens its actions. */
  async function openRow(index: number) {
    active = { row: index, col: cell.col };
    await tick();
    rowMenu = true;
  }

  async function insertBelow() {
    const row = activeRow;
    if (!row) return;
    const before = new Set(sheet.rows.map(item => item.id));
    if (!(await change(current => addRow(current, {}, row.id)))) return;
    const index = rows.findIndex(item => !before.has(item.id));
    if (index >= 0) active = { row: index, col: 0 };
    void focusActive();
  }

  function sortLabel(column: SheetColumn) {
    if (sort?.column !== column.id) return `Sort by ${column.name}`;
    return sort.dir === "asc" ? `Sort ${column.name} descending` : `Stop sorting by ${column.name}`;
  }
</script>

<section class="sheet" aria-label={sheet.title}>
  <div class="main">
    {#if error}<p class="notice" role="alert"><span>{error}</span></p>{/if}
    {#if conflict}
      <p class="notice" role="alert">
        <span>This sheet changed in another window. Reload it before editing.{#if unsavedCount}{" "}Your {unsavedCount} unsaved {unsavedCount === 1 ? "edit is" : "edits are"} kept; save {unsavedCount === 1 ? "it" : "them"} again after reloading.{/if}</span>
        <button type="button" class="button" onclick={() => void reload()}>Reload</button>
      </p>
    {:else if failure}
      <p class="notice" role="alert"><span>{failure}</span><button type="button" class="button" onclick={() => (failure = "")}>Dismiss</button></p>
    {/if}
    {#if unsavedCount && !conflict}
      <p class="notice" role="status">
        <span>{unsavedCount} unsaved {unsavedCount === 1 ? "edit" : "edits"}</span>
        <button type="button" class="button" disabled={pending > 0} onclick={() => void retryUnsaved()}>Save again</button>
        <button type="button" class="button" onclick={discardUnsaved}>Discard</button>
      </p>
    {/if}

    <header>
      <input class="sheet-name" aria-label="Sheet name" value={sheet.title} maxlength={MAX_TITLE} autocomplete="off" onchange={rename} onkeydown={nameKey} {@attach named} />
      {#if sheet.subject}<button type="button" class="class" title="Class" onclick={openDetails}><i style:background={classes.find(item => item.value === classValue)?.color ?? toneOf(sheet.subject)}></i><span>{sheet.subject}</span></button>{/if}
    </header>
    <div class="grid-scroll" bind:this={grid}>
      <table role="grid" aria-label={sheet.title} aria-readonly={conflict}>
        <thead>
          <tr>
            <th class="gutter" scope="col"><span class="sr-only">Row</span></th>
            {#each sheet.columns as column, index (column.id)}
              <th scope="col" class:number={column.type === "number"}
                aria-sort={sort?.column === column.id ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                <div class="column-head">
                  <button type="button" class="sort" aria-label={sortLabel(column)} title={sortLabel(column)} onclick={() => (sort = nextSort(sort, column.id))}>
                    <span class="name">{column.name}</span>
                    {#if sort?.column === column.id}<span class="arrow" class:down={sort.dir === "desc"}><Icon name="up" size={12} /></span>{/if}
                  </button>
                  <span class="column-menu"><OverflowMenu label={`${column.name} column actions`} items={columnItems(column, index)} /></span>
                </div>
              </th>
            {/each}
            <th class="add-column" scope="col">
              {#if sheet.columns.length < MAX_COLUMNS}
                <QuickAdd label="Add column" placeholder="Column name" onsave={newColumn}>
                  {#snippet trigger(props)}
                    <button type="button" class="icon-button" aria-label="Add column" title="Add column" {...props}><Icon name="plus" size={14} /></button>
                  {/snippet}
                  {#snippet chips()}<Select label="New column type" options={typeOptions} bind:value={newColumnType} />{/snippet}
                </QuickAdd>
              {/if}
            </th>
          </tr>
        </thead>
        <tbody>
          {#each rows as row, rowIndex (row.id)}
            <tr>
              <th class="gutter" scope="row">
                {#if rowIndex === cell.row}<span class="sr-only">{rowIndex + 1}</span><OverflowMenu label={`Row ${rowIndex + 1} actions`} placement="bottom-start" items={rowItems} bind:open={rowMenu} />
                {:else}<button type="button" class="row-number" tabindex="-1" aria-label={`Row ${rowIndex + 1} actions`} onclick={() => void openRow(rowIndex)}>{rowIndex + 1}</button>{/if}
              </th>
              {#each sheet.columns as column, colIndex (column.id)}
                {@const isActive = rowIndex === cell.row && colIndex === cell.col}
                {@const isEditing = isActive && editing?.row === row.id && editing.column === column.id}
                {@const kept = unsaved[key(row.id, column.id)]}
                {@const shown = saving[key(row.id, column.id)] ?? kept?.draft ?? cellText(row.cells[column.id])}
                <td class:number={column.type === "number"} class:active={isActive} class:editing={isEditing} class:unsaved={Boolean(kept)}
                  title={kept ? "Not saved" : undefined}
                  aria-selected={isActive} onclick={() => { if (!isActive) { active = { row: rowIndex, col: colIndex }; void focusActive(); } }}
                  ondblclick={() => isActive && !isEditing && startEdit()}>
                  {#if isEditing && editing && column.type === "date"}
                    <input data-active-cell type="date" aria-label={`${column.name}, row ${rowIndex + 1}`} aria-invalid={Boolean(cellError)}
                      value={editing.draft} oninput={(event) => editing && (editing.draft = event.currentTarget.value)}
                      onkeydown={editKey} onblur={() => void commit()} />
                  {:else if isActive}
                    <input data-active-cell aria-label={`${column.name}, row ${rowIndex + 1}`} readonly={!isEditing || conflict}
                      aria-invalid={isEditing && Boolean(cellError)} inputmode={column.type === "number" ? "decimal" : undefined}
                      autocomplete="off" spellcheck={isEditing && column.type === "text"}
                      value={isEditing && editing ? editing.draft : shown}
                      oninput={(event) => editing && (editing.draft = event.currentTarget.value)}
                      onkeydown={(event) => (isEditing ? editKey(event) : !conflict && navKey(event))}
                      onblur={() => isEditing && void commit()} />
                  {:else}
                    <span class="value" title={shown.length > 40 ? shown : undefined}>{shown}</span>
                  {/if}
                </td>
              {/each}
              <td class="filler" aria-hidden="true"></td>
            </tr>
          {/each}
          <tr class="more"><td colspan={sheet.columns.length + 2}><button type="button" class="add-row" disabled={conflict} onclick={() => void newRow()}><Icon name="plus" size={14} />Row</button></td></tr>
          <!-- An empty sheet still has its lines. -->
          {#each { length: Math.max(0, 6 - rows.length) }, line (line)}<tr aria-hidden="true"><td colspan={sheet.columns.length + 2}></td></tr>{/each}
        </tbody>
      </table>
    </div>
    {#if cellError}<p class="notice problem" role="alert">{cellError}</p>{/if}
  </div>

  {#if drawer === "details"}
    <SidePanel title="Class" onclose={() => (drawer = null)}>
      <form id="sheet-details" onsubmit={saveDetails}>
        <Select label="Class" kind="list" options={classes} bind:value={classDraft} />
        {#if drawerError}<p class="problem" role="alert">{drawerError}</p>{/if}
      </form>
      {#snippet footer()}
        <button type="button" class="button" onclick={() => (drawer = null)}>Cancel</button>
        <button type="submit" class="button primary" form="sheet-details" disabled={pending > 0}>Save</button>
      {/snippet}
    </SidePanel>
  {:else if drawnColumn}
    {#key drawnColumn.id}
      <ColumnDrawer column={drawnColumn} error={drawerError} busy={pending > 0} onsave={(patch) => void editColumn(drawnColumn, patch)} onclose={() => (drawer = null)} />
    {/key}
  {/if}
</section>

<style>
  .sheet {
    position: relative;
    display: flex;
    height: 100%;
    min-height: 0;
  }
  header {
    display: flex;
    align-items: center;
    flex: none;
    gap: 10px;
    padding: 20px var(--page-x) 12px;
  }
  /* Outranks the shared field: a name on the page until it is edited. */
  :global(:root body) .sheet-name:not([class*="br-"]) {
    flex: 0 1 auto;
    field-sizing: content;
    min-width: 180px;
    max-width: 100%;
    height: 36px;
    margin-left: -10px;
    padding: 0 10px;
    border-color: transparent;
    background: none;
    font: 650 20px / 1.3 var(--font-ui);
    letter-spacing: -0.01em;
    text-overflow: ellipsis;
  }
  :global(:root body) .sheet-name:not([class*="br-"]):is(:hover, :focus) {
    background: var(--wash);
  }
  .class {
    display: flex;
    align-items: center;
    flex: 0 1 auto;
    gap: 7px;
    min-width: 0;
    height: 28px;
    padding: 0 11px;
    border-radius: min(14px, var(--r-card));
    background: var(--wash);
    font: 500 var(--fs-control) / 1.3 var(--font-ui);
  }
  .class i {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: min(50%, var(--r-card));
  }
  .class span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .main {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }
  .notice {
    max-width: none;
    display: flex;
    align-items: center;
    flex: none;
    gap: 8px;
    margin: 0;
    padding: 8px var(--page-x);
    border-bottom: 1px solid var(--hairline);
  }
  .notice > span {
    flex: 1;
  }
  .notice.problem {
    border-top: 1px solid var(--hairline);
    border-bottom: 0;
    color: var(--error);
  }
  .grid-scroll {
    flex: 1;
    min-height: 0;
    margin: 0 var(--page-x);
    padding-bottom: 32px;
    overflow: auto;
    overscroll-behavior: contain;
  }
  /* The table is as wide as the pane at least: the last, empty column takes what the others leave. */
  table {
    min-width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    font-size: var(--fs-subheading);
  }
  th,
  td {
    height: 38px;
    padding: 0;
    border-bottom: 1px solid var(--hairline);
    text-align: left;
    vertical-align: middle;
  }
  thead th {
    position: sticky;
    top: 0;
    z-index: 2;
    border-bottom: 0;
    background: color-mix(in srgb, var(--ink) 6%, var(--solid-panel));
    color: var(--muted);
    font-weight: 550;
  }
  thead th:first-child {
    border-radius: min(9px, var(--r-card)) 0 0 min(9px, var(--r-card));
  }
  thead th:last-child {
    border-radius: 0 min(9px, var(--r-card)) min(9px, var(--r-card)) 0;
  }
  .gutter {
    position: sticky;
    left: 0;
    z-index: 1;
    width: 48px;
    min-width: 48px;
    background: var(--solid-panel);
    color: var(--subtle);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  thead .gutter {
    z-index: 3;
    background: color-mix(in srgb, var(--ink) 6%, var(--solid-panel));
  }
  .row-number {
    width: 100%;
    height: 37px;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
  }
  .row-number:hover {
    background: var(--wash);
    color: var(--ink);
  }
  .column-head {
    position: relative;
    display: flex;
    align-items: center;
  }
  .sort {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 6px;
    min-width: 0;
    height: 38px;
    padding: 0 12px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
  }
  .sort:hover {
    color: var(--ink);
  }
  th.number .sort {
    justify-content: flex-end;
  }
  .sort .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .arrow {
    display: inline-flex;
    color: var(--accent);
  }
  .arrow.down {
    rotate: 180deg;
  }
  /* A column's ⋯ shows where the pointer or the focus is; always where there is no pointer. */
  .column-menu {
    position: absolute;
    right: 4px;
    background: color-mix(in srgb, var(--ink) 6%, var(--solid-panel));
    opacity: 0;
    transition: opacity var(--motion-ms, 140ms) ease;
  }
  th:is(:hover, :focus-within) .column-menu,
  .column-menu:has(:global([aria-expanded="true"])) {
    opacity: 1;
  }
  @media (hover: none) {
    .column-menu {
      opacity: 1;
    }
    .sort {
      padding-right: 38px;
    }
  }
  .add-column {
    width: 100%;
    padding: 0 4px;
  }
  .more td {
    height: 40px;
  }
  .add-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 39px;
    padding: 0 0 0 17px;
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  .add-row:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 4%, transparent);
    color: var(--ink);
  }
  td {
    min-width: 170px;
    max-width: 360px;
    cursor: cell;
  }
  td.number {
    min-width: 120px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  td.filler {
    min-width: 0;
    cursor: default;
  }
  .value {
    display: block;
    padding: 0 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Outranks the shared field: a cell's field sits flush in its cell. */
  :global(:root body) td input[data-active-cell]:not([class*="br-"]) {
    display: block;
    width: 100%;
    height: 37px;
    min-width: 0;
    padding: 0 12px;
    border: 0;
    border-radius: 0;
    outline: none;
    background: none;
    box-shadow: none;
    color: inherit;
    font: inherit;
    text-align: inherit;
  }
  td.active {
    outline: 2px solid color-mix(in srgb, var(--accent) 45%, transparent);
    outline-offset: -2px;
  }
  td.active:focus-within {
    outline-color: var(--accent);
  }
  td.editing {
    background: var(--sunk);
  }
  /* An edit that is not saved keeps a warning corner. */
  td.unsaved {
    background: linear-gradient(225deg, var(--warning) 6px, transparent 6px);
  }
  td input[aria-invalid="true"] {
    color: var(--error);
  }
  tr:is([aria-hidden], .more) td {
    max-width: none;
    cursor: default;
  }
  @media (max-width: 760px) {
    .notice {
      padding-inline: 14px;
    }
    header {
      flex-wrap: wrap;
      row-gap: 4px;
      padding: 8px 18px 10px;
    }
    .grid-scroll {
      margin: 0 8px;
    }
    td {
      min-width: 130px;
    }
    td.number {
      min-width: 100px;
    }
  }
</style>
