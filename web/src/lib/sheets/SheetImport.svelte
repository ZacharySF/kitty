<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "../Icon.svelte";
  import Select, { type SelectOption } from "../ui/Select.svelte";
  import {
    COLUMN_TYPES, MAX_TITLE, TYPE_LABELS, cellText, confirmImport, decodeCsv, importFormat, importSizeError, importTitle, previewImport, toBase64,
    type ImportPreview, type ImportSource, type Sheet, type SheetColumnType,
  } from "../sheets";

  /**
   * Import a .csv or .xlsx: pick a file (size checked here first), see the first typed rows,
   * choose the worksheet and whether row one is the header, rename or retype columns, then
   * name the sheet and file it under a class. Nothing is written before "Import".
   */
  let { classes, subject = "none", onimported, onclose }: {
    /** Class choices: "none" and subject IDs as strings. */
    classes: SelectOption[];
    subject?: string;
    onimported: (sheet: Sheet) => void;
    onclose: () => void;
  } = $props();

  const id = $props.id();
  const typeOptions = COLUMN_TYPES.map(value => ({ value, label: TYPE_LABELS[value] }));
  let dialog: HTMLDialogElement;
  let source = $state<ImportSource | null>(null);
  let preview = $state<ImportPreview | null>(null);
  let columns = $state<{ name: string; type: string }[]>([]);
  let title = $state("");
  let classValue = $state(untrack(() => subject));
  let worksheet = $state("");
  let error = $state("");
  let busy = $state(false);

  const worksheetOptions = $derived((preview?.sheets ?? []).map(name => ({ value: name, label: name })));
  const ready = $derived(Boolean(source && preview && title.trim() && columns.every(column => column.name.trim())));

  onMount(() => dialog.showModal());

  async function pick(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    error = "";
    preview = null;
    source = null;
    const format = importFormat(file.name);
    if (!format) {
      error = "Choose a .csv or .xlsx file.";
      input.value = "";
      return;
    }
    const tooBig = importSizeError(format, file.size);
    if (tooBig) {
      error = tooBig;
      input.value = "";
      return;
    }
    busy = true;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const data = format === "csv" ? decodeCsv(bytes) : toBase64(bytes);
      source = { format, data };
      title = importTitle(file.name);
      await load({});
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  /** Reads the preview again; column edits start over from what it detects. */
  async function load(options: { sheet?: string; header?: boolean }) {
    if (!source) return;
    busy = true;
    try {
      preview = await previewImport(source, options);
      columns = preview.columns.map(column => ({ ...column }));
      worksheet = preview.sheet ?? "";
      error = "";
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  async function confirm(event: SubmitEvent) {
    event.preventDefault();
    if (!source || !preview || !ready || busy) return;
    busy = true;
    try {
      const sheet = await confirmImport(source, {
        sheet: preview.sheet ?? undefined,
        header: preview.header,
        title: title.trim(),
        subjectId: classValue === "none" ? null : Number(classValue),
        columns: columns.map(column => ({ name: column.name.trim(), type: column.type as SheetColumnType })),
      });
      onimported(sheet);
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} class="workspace-dialog sheet-import" aria-labelledby={`${id}-title`} oncancel={onclose}>
  <header>
    <h2 id={`${id}-title`}>Import a sheet</h2>
    <button type="button" class="icon-button" aria-label="Close import" title="Close import" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>
  <form onsubmit={confirm}>
    <label class="field">
      <span>File</span>
      <input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        aria-describedby={`${id}-limits`} disabled={busy} onchange={pick} />
      <small id={`${id}-limits`}>UTF-8 CSV up to 2 MiB, XLSX up to 5 MiB.</small>
    </label>
    {#if error}<p class="problem" role="alert">{error}</p>{/if}

    {#if preview}
      <div class="row">
        <label class="field grow">
          <span>Title</span>
          <input bind:value={title} required maxlength={MAX_TITLE} autocomplete="off" />
        </label>
        <div class="field">
          <span aria-hidden="true">Class</span>
          <Select label="Class" kind="list" options={classes} bind:value={classValue} />
        </div>
      </div>
      <div class="row">
        {#if preview.sheets.length > 1}
          <div class="field">
            <span aria-hidden="true">Worksheet</span>
            <Select label="Worksheet" options={worksheetOptions} value={worksheet} disabled={busy}
              onchange={(value) => void load({ sheet: value })} />
          </div>
        {/if}
        <label class="check">
          <input type="checkbox" checked={preview.header} disabled={busy}
            onchange={(event) => void load({ sheet: preview?.sheet ?? undefined, header: event.currentTarget.checked })} />
          <span>First row is the header</span>
        </label>
      </div>

      <div class="table-scroll">
        <table aria-label="Import preview">
          <thead>
            <tr>
              {#each columns as column, index (index)}
                <th scope="col">
                  <input class="name" aria-label={`Column ${index + 1} name`} bind:value={column.name} required maxlength="100" autocomplete="off" />
                  <Select label={`Column ${index + 1} type`} options={typeOptions} bind:value={column.type} />
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each preview.rows as cells, rowIndex (rowIndex)}
              <tr>
                {#each columns as column, index (index)}
                  <td class:number={column.type === "number"}>{cellText(cells[index])}</td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="summary" role="status">
        {preview.total_rows} {preview.total_rows === 1 ? "row" : "rows"}{#if preview.skipped}, {preview.skipped} skipped{/if}
      </p>
      {#if preview.warnings.length}
        <ul class="warnings">{#each preview.warnings as warning, index (index)}<li>{warning}</li>{/each}</ul>
      {/if}
    {:else if busy}
      <p class="summary" role="status">Reading the file…</p>
    {/if}

    <footer>
      <button type="button" class="pill" onclick={onclose}>Cancel</button>
      <button type="submit" class="pill primary" disabled={!ready || busy}>
        {preview ? `Import ${preview.total_rows} ${preview.total_rows === 1 ? "row" : "rows"}` : "Import"}
      </button>
    </footer>
  </form>
</dialog>

<style>
  .sheet-import {
    max-width: 860px;
  }
  .sheet-import h2 {
    font-size: var(--fs-heading);
  }
  .field {
    display: grid;
    gap: 6px;
    min-width: 0;
  }
  .field > span {
    font-size: var(--fs-label);
    font-weight: 600;
    color: var(--muted);
  }
  .field small,
  .summary {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 12px;
  }
  .grow {
    flex: 1 1 240px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: var(--control-h);
    color: var(--ink);
  }
  .problem {
    margin: 0;
    color: var(--error);
  }
  .table-scroll {
    max-height: 340px;
    overflow: auto;
    border-top: 1px solid var(--hairline);
    border-bottom: 1px solid var(--hairline);
  }
  table {
    border-collapse: collapse;
    font-size: 13px;
  }
  th,
  td {
    padding: 4px 8px;
    border-right: 1px solid var(--hairline);
    text-align: left;
    vertical-align: top;
  }
  th {
    position: sticky;
    top: 0;
    z-index: 1;
    display: table-cell;
    min-width: 150px;
    background: var(--surface);
    border-bottom: 1px solid var(--hairline);
  }
  th .name {
    width: 100%;
    height: var(--control-h);
    margin-bottom: 4px;
    font-weight: 600;
  }
  td {
    max-width: 260px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    border-bottom: 1px solid var(--hairline);
  }
  td.number {
    text-align: right;
    font-family: var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  .warnings {
    margin: 0;
    padding-left: 18px;
    color: var(--warning);
    font-size: 12px;
  }
  footer .pill {
    min-height: var(--control-h);
  }
</style>
