<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import Icon from "../Icon.svelte";
  import { onBlockChange } from "../live";
  import { isConflict } from "../quickNotes";
  import { useFocus } from "../rika/focus.svelte";
  import EditDrawer from "../ui/EditDrawer.svelte";
  import OverflowMenu, { type OverflowItem } from "../ui/OverflowMenu.svelte";
  import QuickAdd from "../ui/QuickAdd.svelte";
  import Select, { type SelectOption } from "../ui/Select.svelte";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import ColumnDrawer from "./ColumnDrawer.svelte";
  import {
    COLUMN_TYPES, MAX_COLUMNS, MAX_NAME, MAX_TITLE, TYPE_LABELS,
    addColumn, addRow, cellText, deleteColumn, deleteRow, deleteSheet, exportSheet, getSheet, gridKey, moveCell, moveColumn, moveRow,
    nextSort, parseCell, retryPlan, saveColumn, saveRow, saveSheet, sortRows,
    type CellPos, type GridMove, type Sheet, type SheetCell, type SheetColumn, type SheetColumnType, type SortState, type UnsavedEdits,
  } from "../sheets";

  /**
   * One sheet: its title and class, and the grid. The active cell is a read-only field, so
   * keys go to the grid rather than to the app's single-letter shortcuts; typing or Enter
   * edits it. Every write names the revision it was read at and the returned sheet replaces
   * the local one; a 409 means another window changed it first.
   */
  let { sheet: initial, classes, ondeleted }: {
    sheet: Sheet;
    /** Class choices: "none" and subject IDs as strings. */
    classes: SelectOption[];
    ondeleted: () => void;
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
  let titleDraft = $state("");
  let classDraft = $state("none");
  let grid = $state<HTMLElement>();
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
  $effect(() => {
    pane.setTrail("sheets", [{ label: sheet.title }], () => (location.hash = "#sheets"));
    return () => pane.clearTrail("sheets");
  });

  /** Runs writes one after another, each against the sheet the previous one returned. */
  function change(run: (current: Sheet) => Promise<Sheet>): Promise<boolean> {
    pending += 1;
    const done = queue.then(async () => {
      if (conflict) return false;
      try {
        sheet = await run(sheet);
        failure = "";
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
    if (!window.confirm(`Discard ${unsavedCount} unsaved ${unsavedCount === 1 ? "edit" : "edits"}?`)) return;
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
    titleDraft = sheet.title;
    classDraft = classValue;
    drawerError = "";
    drawer = "details";
  }

  async function saveDetails(event: SubmitEvent) {
    event.preventDefault();
    const patch: { title?: string; subjectId?: number | null } = {};
    if (titleDraft.trim() !== sheet.title) patch.title = titleDraft.trim();
    if (classDraft !== classValue) patch.subjectId = classDraft === "none" ? null : Number(classDraft);
    if (!Object.keys(patch).length) {
      drawer = null;
      return;
    }
    const before = failure;
    if (await change(current => saveSheet(current, patch))) drawer = null;
    else if (!conflict) {
      drawerError = failure;
      failure = before;
    }
  }

  function changeClass(value: string) {
    if (value === classValue) return;
    void change(current => saveSheet(current, { subjectId: value === "none" ? null : Number(value) }));
  }

  async function trash() {
    if (!window.confirm(`Move “${sheet.title}” and its rows to Trash?`)) return;
    await queue;
    try {
      await deleteSheet(sheet);
      ondeleted();
    } catch (cause) {
      if (isConflict(cause)) conflict = true;
      else failure = (cause as Error).message;
    }
  }

  async function download(format: "csv" | "xlsx") {
    try {
      await exportSheet(sheet, format);
    } catch (cause) {
      failure = (cause as Error).message;
    }
  }

  const sheetItems = $derived<OverflowItem[]>([
    { label: "Rename or change class…", onselect: openDetails },
    { label: "Export CSV", icon: "download", onselect: () => void download("csv") },
    { label: "Export XLSX", icon: "download", onselect: () => void download("xlsx") },
    { separator: true },
    { label: "Insert row below", disabled: !activeRow, onselect: () => void insertBelow() },
    { label: "Move row up", disabled: !activeRow || Boolean(sort) || cell.row === 0, onselect: () => void shiftRow(-1) },
    { label: "Move row down", disabled: !activeRow || Boolean(sort) || cell.row >= rows.length - 1, onselect: () => void shiftRow(1) },
    { separator: true },
    { label: "Move to Trash", danger: true, onselect: () => void trash() },
  ]);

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

<section class="sheet" aria-labelledby="sheet-title">
  <header class="head">
    <div class="title">
      <a class="back" href="#sheets"><Icon name="arrow" size={13} />Sheets</a>
      <h1 id="sheet-title">{sheet.title}</h1>
    </div>
    <div class="actions">
      <div class="class-pick">
        <Select label="Class" kind="list" options={classes} value={classValue} onchange={changeClass} />
      </div>
      <button type="button" class="pill primary page-action" onclick={() => void newRow()}><Icon name="plus" size={14} />Add row</button>
      <OverflowMenu label="Sheet actions" items={sheetItems} />
    </div>
  </header>

  {#if conflict}
    <p class="error-banner" role="alert">
      This sheet changed in another window. Reload it before editing.
      {#if unsavedCount}Your {unsavedCount} unsaved {unsavedCount === 1 ? "edit is" : "edits are"} kept; save {unsavedCount === 1 ? "it" : "them"} again after reloading.{/if}
      <button type="button" class="button" onclick={() => void reload()}>Reload</button>
    </p>
  {:else if failure}
    <p class="error-banner" role="alert">{failure} <button type="button" class="button" onclick={() => (failure = "")}>Dismiss</button></p>
  {/if}
  {#if unsavedCount && !conflict}
    <p class="error-banner" role="status">
      {unsavedCount} unsaved {unsavedCount === 1 ? "edit" : "edits"} (marked in the grid).
      <button type="button" class="button" disabled={pending > 0} onclick={() => void retryUnsaved()}>Save again</button>
      <button type="button" class="button" onclick={discardUnsaved}>Discard</button>
    </p>
  {/if}

  <div class="grid-scroll" bind:this={grid}>
    <table role="grid" aria-label={sheet.title} aria-readonly={conflict}>
      <thead>
        <tr>
          <th class="gutter" scope="col"><span class="sr-only">Row</span></th>
          {#each sheet.columns as column, index (column.id)}
            <th scope="col" class:number={column.type === "number"}
              aria-sort={sort?.column === column.id ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
              <div class="column-head">
                <button type="button" class="sort" aria-label={sortLabel(column)} title={sortLabel(column)}
                  onclick={() => (sort = nextSort(sort, column.id))}>
                  <span class="name">{column.name}</span>
                  <span class="type">{TYPE_LABELS[column.type]}{column.default === "today" ? " · today" : ""}</span>
                  {#if sort?.column === column.id}<span class="arrow" aria-hidden="true">{sort.dir === "asc" ? "↑" : "↓"}</span>{/if}
                </button>
                <OverflowMenu label={`${column.name} column actions`} items={columnItems(column, index)} />
              </div>
            </th>
          {/each}
          <th class="add-column" scope="col">
            {#if sheet.columns.length < MAX_COLUMNS}
              <QuickAdd label="Add column" placeholder="Column name" onsave={newColumn}>
                {#snippet trigger(props)}
                  <button type="button" class="icon-button" aria-label="Add column" title="Add column" {...props}><Icon name="plus" size={14} /></button>
                {/snippet}
                {#snippet chips()}
                  <Select label="New column type" options={typeOptions} bind:value={newColumnType} />
                {/snippet}
              </QuickAdd>
            {/if}
          </th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row, rowIndex (row.id)}
          <tr>
            <th class="gutter" scope="row">{rowIndex + 1}</th>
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
      </tbody>
    </table>
    {#if !rows.length}
      <p class="empty">No rows yet. Add one to start.</p>
    {/if}
  </div>
  <p class="cell-error" role="alert">{cellError}</p>
  {#if activeRow}
    <div class="row-actions">
      <button type="button" class="pill" onclick={() => void removeRow()}>Delete row {cell.row + 1}</button>
    </div>
  {/if}
</section>

{#if drawer === "details"}
  <EditDrawer title="Sheet" meta={sheet.title} closeLabel="Close sheet details" onclose={() => (drawer = null)}>
    <form id="sheet-details" class="fields" onsubmit={saveDetails}>
      <label class="field">
        <span>Title</span>
        <input bind:value={titleDraft} required maxlength={MAX_TITLE} autocomplete="off" />
      </label>
      <div class="field">
        <span aria-hidden="true">Class</span>
        <Select label="Class" kind="list" options={classes} bind:value={classDraft} />
      </div>
      {#if drawerError}<p class="problem" role="alert">{drawerError}</p>{/if}
    </form>
    {#snippet footer()}
      <span class="grow"></span>
      <button type="button" class="pill" onclick={() => (drawer = null)}>Cancel</button>
      <button type="submit" class="pill primary" form="sheet-details" disabled={!titleDraft.trim() || pending > 0}>Save changes</button>
    {/snippet}
  </EditDrawer>
{:else if drawnColumn}
  {#key drawnColumn.id}
    <ColumnDrawer column={drawnColumn} error={drawerError} busy={pending > 0}
      onsave={(patch) => void editColumn(drawnColumn, patch)} ondelete={() => void removeColumn(drawnColumn)} onclose={() => (drawer = null)} />
  {/key}
{/if}

<style>
  .sheet {
    display: flex;
    flex-direction: column;
    gap: 14px;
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
  .title {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .title h1 {
    margin: 0;
    overflow-wrap: anywhere;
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
  .back:hover {
    color: var(--ink);
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .class-pick {
    min-width: 150px;
  }
  .error-banner {
    margin: 0;
  }
  .grid-scroll {
    max-width: 100%;
    max-height: calc(100vh - 220px);
    overflow: auto;
    border-top: 1px solid var(--hairline);
    border-bottom: 1px solid var(--hairline);
  }
  table {
    border-collapse: separate;
    border-spacing: 0;
    font-size: var(--fs-control);
  }
  th,
  td {
    height: var(--control-h);
    padding: 0;
    border-right: 1px solid var(--hairline);
    border-bottom: 1px solid var(--hairline);
    text-align: left;
    vertical-align: middle;
  }
  thead th {
    position: sticky;
    top: 0;
    z-index: 2;
    display: table-cell;
    background: var(--surface);
    font-weight: 600;
  }
  .gutter {
    position: sticky;
    left: 0;
    z-index: 1;
    min-width: 40px;
    padding: 0 8px;
    background: var(--surface);
    color: var(--subtle);
    font-family: var(--font-code);
    font-size: 11px;
    font-weight: 400;
    text-align: right;
  }
  thead .gutter {
    z-index: 3;
  }
  .column-head {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-right: 2px;
  }
  .sort {
    display: flex;
    align-items: baseline;
    gap: 6px;
    flex: 1;
    min-width: 0;
    min-height: var(--control-h);
    padding: 4px 8px;
    border: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  th.number .sort {
    justify-content: flex-end;
  }
  .sort .name {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .sort .type {
    color: var(--muted);
    font-size: 11px;
    font-weight: 400;
    white-space: nowrap;
  }
  .sort .arrow {
    color: var(--accent);
  }
  .add-column {
    padding: 0 4px;
    border-right: 0;
  }
  td {
    min-width: 140px;
    max-width: 320px;
    cursor: cell;
  }
  td.number {
    min-width: 90px;
    text-align: right;
    font-family: var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  td.filler {
    min-width: 0;
    border-right: 0;
    cursor: default;
  }
  .value {
    display: block;
    padding: 0 8px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  td input {
    display: block;
    width: 100%;
    height: calc(var(--control-h) - 1px);
    min-width: 0;
    margin: 0;
    padding: 0 8px;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: inherit;
  }
  td.active {
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  td.editing {
    background: var(--surface-raised);
  }
  td.unsaved {
    box-shadow: inset 3px 0 0 var(--warning);
  }
  td.unsaved.active {
    box-shadow: inset 0 0 0 2px var(--accent), inset 5px 0 0 var(--warning);
  }
  td input[aria-invalid="true"] {
    color: var(--error);
  }
  .empty {
    margin: 0;
    padding: 14px 8px;
    color: var(--muted);
  }
  .cell-error {
    min-height: 1.3em;
    margin: 0;
    color: var(--error);
    font-size: 12px;
  }
  .cell-error:empty {
    min-height: 0;
  }
  .row-actions {
    display: flex;
    gap: 8px;
  }
  .fields {
    display: grid;
    gap: 14px;
  }
  .field {
    display: grid;
    gap: 6px;
  }
  .field > span {
    font-size: var(--fs-label);
    font-weight: 600;
    color: var(--muted);
  }
  .field input {
    height: var(--control-h);
    min-width: 0;
  }
  .problem {
    margin: 0;
    color: var(--error);
  }
  .grow {
    flex: 1;
  }
</style>
