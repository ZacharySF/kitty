/**
 * Sheets: small typed spreadsheets (src/kitty/core/sheets.py is the spec; rika-server answers
 * `/api/sheets/...`, the Python worker imports and exports files). The requests, plus the
 * grid's pure helpers (moving the active cell, view-only sorting, typed input), so node tests
 * cover them.
 */
import { api, downloadApi } from "./api.ts";

export type SheetColumnType = "text" | "number" | "date";
export type SheetColumn = { id: string; name: string; type: SheetColumnType; default: "today" | null };
export type SheetCell = string | number;
export type SheetRow = { id: string; cells: Record<string, SheetCell>; created_at: string; updated_at: string };
export type SheetSummary = {
  id: number;
  title: string;
  subject_id: number | null;
  subject: string | null;
  template: string | null;
  column_count: number;
  row_count: number;
  revision: number;
  created_at: string;
  updated_at: string;
};
export type Sheet = Omit<SheetSummary, "column_count" | "row_count"> & { columns: SheetColumn[]; rows: SheetRow[] };
export type NewColumn = { name: string; type: SheetColumnType; default?: "today" | null };
export type SheetTemplate = { id: string; name: string; description: string; columns: NewColumn[] };
export type QuantSetup = { subject_id: number; created_subject: boolean; created_sheet: boolean; sheet: Sheet };
/** What a write names: the sheet and the revision it was read at (a stale one is a 409). */
export type SheetRef = Pick<Sheet, "id" | "revision">;

export const COLUMN_TYPES: readonly SheetColumnType[] = ["text", "number", "date"];
export const TYPE_LABELS: Record<SheetColumnType, string> = { text: "Text", number: "Number", date: "Date" };
/** The server's limits (sheets.py MAX_*), checked before a request where the UI can. */
export const MAX_TITLE = 200;
export const MAX_NAME = 100;
export const MAX_CELL = 4000;
export const MAX_COLUMNS = 50;

// ------------------------------------------------------------------------------ requests

export function sheetsQuery(subjectId?: number | null): string {
  return subjectId == null ? "" : `?subject_id=${subjectId}`;
}

type Request = { path: string; body: Record<string, unknown> };
/** `fields` without its undefined entries (an absent field is "leave it"; null is a value). */
function defined(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}
function write(op: string, sheet: SheetRef, fields: Record<string, unknown> = {}): Request {
  return { path: `/sheets/${op}`, body: { id: sheet.id, revision: sheet.revision, ...defined(fields) } };
}

/** The `POST /api/sheets/<op>` each write sends (sheets.WRITES). */
export const sheetRequests = {
  create: (opts: { title: string; subjectId?: number | null; columns?: NewColumn[]; template?: string }): Request => ({
    path: "/sheets/create",
    body: {
      title: opts.title,
      ...(opts.subjectId != null ? { subject_id: opts.subjectId } : {}),
      ...(opts.columns ? { columns: opts.columns } : {}),
      ...(opts.template ? { template: opts.template } : {}),
    },
  }),
  save: (sheet: SheetRef, patch: { title?: string; subjectId?: number | null }) =>
    write("save", sheet, { title: patch.title, subject_id: patch.subjectId }),
  remove: (sheet: SheetRef) => write("delete", sheet),
  quant: (): Request => ({ path: "/sheets/quant", body: {} }),
  /** `after` omitted: the end; null: first. */
  addColumn: (sheet: SheetRef, column: NewColumn, after?: string | null) =>
    write("columns/add", sheet, { name: column.name, type: column.type, default: column.default, after }),
  saveColumn: (sheet: SheetRef, column: string, patch: { name?: string; type?: SheetColumnType; default?: "today" | null }) =>
    write("columns/save", sheet, { column, name: patch.name, type: patch.type, default: patch.default }),
  deleteColumn: (sheet: SheetRef, column: string) => write("columns/delete", sheet, { column }),
  moveColumn: (sheet: SheetRef, column: string, after: string | null) => write("columns/move", sheet, { column, after }),
  /** New-row cells; date columns that default to today and are not given get today. */
  addRow: (sheet: SheetRef, cells: Record<string, SheetCell> = {}, after?: string | null) =>
    write("rows/add", sheet, { cells, after }),
  /** Some cells of a row; null clears one. */
  saveRow: (sheet: SheetRef, row: string, cells: Record<string, SheetCell | null>) => write("rows/save", sheet, { row, cells }),
  deleteRow: (sheet: SheetRef, row: string) => write("rows/delete", sheet, { row }),
  moveRow: (sheet: SheetRef, row: string, after: string | null) => write("rows/move", sheet, { row, after }),
};
const send = <T = Sheet>(request: Request) => api<T>(request.path, request.body);

/** Live sheets, most recently edited first; `subjectId` keeps one class's. */
export function listSheets(opts: { subjectId?: number | null } = {}): Promise<SheetSummary[]> {
  return api<{ sheets: SheetSummary[] }>(`/sheets${sheetsQuery(opts.subjectId)}`).then(data => data.sheets);
}

/** A new sheet from `columns`, a `template`, or two text columns; `subjectId` files it under a class. */
export function createSheet(opts: { title: string; subjectId?: number | null; columns?: NewColumn[]; template?: string }): Promise<Sheet> {
  return send(sheetRequests.create(opts));
}

export const getSheet = (id: number) => api<Sheet>(`/sheets/${id}`);
export const listTemplates = () => api<{ templates: SheetTemplate[] }>("/sheets/templates").then(data => data.templates);
/** Makes sure the Quant class and its tricks log exist; running it again changes nothing. */
export const setupQuant = () => send<QuantSetup>(sheetRequests.quant());
export const saveSheet = (sheet: SheetRef, patch: { title?: string; subjectId?: number | null }) => send(sheetRequests.save(sheet, patch));
/** Moves the sheet and its rows to Trash. */
export const deleteSheet = (sheet: SheetRef) => send<{ ok: true }>(sheetRequests.remove(sheet));
export const addColumn = (sheet: SheetRef, column: NewColumn, after?: string | null) => send(sheetRequests.addColumn(sheet, column, after));
export const saveColumn = (sheet: SheetRef, column: string, patch: { name?: string; type?: SheetColumnType; default?: "today" | null }) =>
  send(sheetRequests.saveColumn(sheet, column, patch));
export const deleteColumn = (sheet: SheetRef, column: string) => send(sheetRequests.deleteColumn(sheet, column));
export const moveColumn = (sheet: SheetRef, column: string, after: string | null) => send(sheetRequests.moveColumn(sheet, column, after));
export const addRow = (sheet: SheetRef, cells: Record<string, SheetCell> = {}, after?: string | null) => send(sheetRequests.addRow(sheet, cells, after));
export const saveRow = (sheet: SheetRef, row: string, cells: Record<string, SheetCell | null>) => send(sheetRequests.saveRow(sheet, row, cells));
export const deleteRow = (sheet: SheetRef, row: string) => send(sheetRequests.deleteRow(sheet, row));
export const moveRow = (sheet: SheetRef, row: string, after: string | null) => send(sheetRequests.moveRow(sheet, row, after));

/** The hash route that opens one sheet. */
export function sheetHref(id: number): string {
  return `#sheets/${id}`;
}
/** The sheet `#sheets/<number>` names, or null. */
export function sheetFromHash(hash: string): number | null {
  const match = /^#?sheets\/([1-9][0-9]{0,15})$/.exec(hash);
  return match ? Number(match[1]) : null;
}

// ---------------------------------------------------------------------- import and export

export type ImportFormat = "csv" | "xlsx";
/** The worker's limits: CSV text and decoded .xlsx bytes. */
export const IMPORT_LIMITS: Record<ImportFormat, number> = { csv: 2 * 1024 * 1024, xlsx: 5 * 1024 * 1024 };
export type ImportSource = { format: ImportFormat; data: string };
export type ImportOptions = { sheet?: string; header?: boolean; title?: string; subjectId?: number | null; columns?: { name: string; type: SheetColumnType }[] };
export type ImportPreview = {
  format: ImportFormat;
  /** Worksheet names of an .xlsx ([] for CSV). */
  sheets: string[];
  sheet: string | null;
  header: boolean;
  columns: { name: string; type: SheetColumnType }[];
  /** The first typed rows, cells in column order. */
  rows: (SheetCell | null)[][];
  total_rows: number;
  skipped: number;
  warnings: string[];
};

export function importFormat(fileName: string): ImportFormat | null {
  const match = /\.(csv|xlsx)$/i.exec(fileName);
  return match ? (match[1].toLowerCase() as ImportFormat) : null;
}
export function importTitle(fileName: string): string {
  return fileName.replace(/\.[^.]*$/, "").trim().slice(0, MAX_TITLE) || "Imported sheet";
}
/** Why a file of `bytes` is too big to import, or null. */
export function importSizeError(format: ImportFormat, bytes: number): string | null {
  if (bytes <= IMPORT_LIMITS[format]) return null;
  return format === "csv"
    ? "CSV files can be at most 2 MiB. Split the file and import each part."
    : "XLSX files can be at most 5 MiB. Remove unused worksheets or save it as CSV.";
}
/** Decode CSV without silently replacing invalid bytes or guessing an encoding. */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("CSV files must use UTF-8 encoding. Save or export the file as UTF-8 CSV and try again.");
  }
}
/** Base64 of file bytes (an .xlsx travels as text in the JSON body). */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}
/** The body of `POST /api/sheets/import[/preview]`. */
export function importRequest(source: ImportSource, options: ImportOptions = {}): Record<string, unknown> {
  return defined({
    format: source.format, data: source.data, sheet: options.sheet, header: options.header,
    title: options.title, subject_id: options.subjectId, columns: options.columns,
  });
}
export const previewImport = (source: ImportSource, options: ImportOptions = {}) =>
  api<ImportPreview>("/sheets/import/preview", importRequest(source, options));
export const confirmImport = (source: ImportSource, options: ImportOptions) => api<Sheet>("/sheets/import", importRequest(source, options));

export type ExportFormat = "csv" | "xlsx";
export const exportPath = (id: number, format: ExportFormat) => `/sheets/${id}/export.${format}`;
/** A file name from the sheet title, without characters file systems refuse. */
export function exportName(title: string, format: ExportFormat): string {
  const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return `${base || "sheet"}.${format}`;
}
export const exportSheet = (sheet: Pick<Sheet, "id" | "title">, format: ExportFormat) =>
  downloadApi(exportPath(sheet.id, format), exportName(sheet.title, format));

// ------------------------------------------------------------------------- the list

/** One class's sheets (`"none"`: the unfiled ones; null: all). */
export function filterSheets<T extends Pick<SheetSummary, "subject_id">>(sheets: T[], subject: number | "none" | null): T[] {
  if (subject === null) return sheets;
  return sheets.filter(sheet => (subject === "none" ? sheet.subject_id === null : sheet.subject_id === subject));
}

// ------------------------------------------------------------------------- values

const NUMBER = /^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;
const THOUSANDS = /^[+-]?[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]*)?$/;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const SPACE = /^[ \t\r\n]+|[ \t\r\n]+$/g;

/** A number as a cell shows it (sheets.number_text): integers plainly, others positionally, never with an exponent. */
export function numberText(value: number): string {
  const text = String(value);
  const match = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
  if (!match) return text;
  const [, sign, lead, rest = "", power] = match;
  const digits = lead + rest;
  const point = 1 + Number(power);
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  if (point >= digits.length) return sign + digits + "0".repeat(point - digits.length);
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}
export function cellText(value: SheetCell | null | undefined): string {
  return value == null ? "" : typeof value === "number" ? numberText(value) : value;
}

function realDay(text: string): boolean {
  if (!DATE.test(text)) return false;
  const [year, month, day] = text.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day && year >= 1;
}

/** Typed input as the server will store it (sheets._cell): `value` null clears the cell. */
export function parseCell(column: Pick<SheetColumn, "name" | "type">, input: string): { value: SheetCell | null } | { error: string } {
  if (column.type === "text") {
    if (input.includes("\u0000")) return { error: `${column.name} must be text` };
    if (input.length > MAX_CELL) return { error: `Cells are limited to ${MAX_CELL} characters` };
    return { value: input || null };
  }
  let text = input.replace(SPACE, "");
  if (!text) return { value: null };
  if (column.type === "date") return realDay(text) ? { value: text } : { error: `${column.name} must be a date (YYYY-MM-DD)` };
  if (THOUSANDS.test(text)) text = text.replaceAll(",", "");
  const number = NUMBER.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(number)) return { error: `${column.name} must be a number` };
  return { value: Object.is(number, -0) ? 0 : number };
}

/** Cell drafts a failed or refused save could not store, by `row:column`, kept until saved or discarded. */
export type UnsavedEdits = Record<string, { row: string; column: string; draft: string }>;
/** Which kept drafts can still be saved on `sheet` as now read, and which cannot (and why). */
export function retryPlan(unsaved: UnsavedEdits, sheet: Pick<Sheet, "columns" | "rows">): {
  apply: { key: string; row: string; column: string; value: SheetCell | null }[];
  stuck: { key: string; draft: string; reason: string }[];
} {
  const apply: { key: string; row: string; column: string; value: SheetCell | null }[] = [];
  const stuck: { key: string; draft: string; reason: string }[] = [];
  for (const [key, edit] of Object.entries(unsaved)) {
    const column = sheet.columns.find(item => item.id === edit.column);
    if (!sheet.rows.some(item => item.id === edit.row)) stuck.push({ key, draft: edit.draft, reason: "Its row was deleted" });
    else if (!column) stuck.push({ key, draft: edit.draft, reason: "Its column was deleted" });
    else {
      const parsed = parseCell(column, edit.draft);
      if ("error" in parsed) stuck.push({ key, draft: edit.draft, reason: parsed.error });
      else apply.push({ key, row: edit.row, column: edit.column, value: parsed.value });
    }
  }
  return { apply, stuck };
}

// ------------------------------------------------------------------------- sorting

export type SortState = { column: string; dir: "asc" | "desc" } | null;

/** A header click: ascending, then descending, then the stored order. */
export function nextSort(sort: SortState, column: string): SortState {
  if (sort?.column !== column) return { column, dir: "asc" };
  return sort.dir === "asc" ? { column, dir: "desc" } : null;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function compare(a: SheetCell, b: SheetCell, type: SheetColumnType): number {
  if (type === "number" && typeof a === "number" && typeof b === "number") return a - b;
  if (type === "date") return a < b ? -1 : a > b ? 1 : 0;
  return collator.compare(cellText(a), cellText(b));
}

/** The rows as the view shows them: sorted by one column (empty cells last either way), ties in stored order. */
export function sortRows(rows: SheetRow[], columns: SheetColumn[], sort: SortState): SheetRow[] {
  const column = sort && columns.find(item => item.id === sort.column);
  if (!sort || !column) return rows;
  const sign = sort.dir === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: row.cells[column.id] }))
    .sort((a, b) => {
      const emptyA = a.value === undefined || a.value === "";
      const emptyB = b.value === undefined || b.value === "";
      if (emptyA || emptyB) return emptyA === emptyB ? a.index - b.index : emptyA ? 1 : -1;
      return sign * compare(a.value, b.value, column.type) || a.index - b.index;
    })
    .map(item => item.row);
}

// ------------------------------------------------------------------------- the grid's keys

export type CellPos = { row: number; col: number };
export type GridMove = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Tab" | "Shift+Tab" | "Enter" | "Shift+Enter" | "Home" | "End";

/**
 * Where the active cell goes on `key` in a `rows` × `cols` grid. Arrows, Home and End stop at
 * the edges; Tab and Shift+Tab wrap between rows and give null past either end (focus leaves
 * the grid); Enter (after a commit) moves down, Shift+Enter up. Null for any other key.
 */
export function moveCell(pos: CellPos, key: string, rows: number, cols: number): CellPos | null {
  if (rows < 1 || cols < 1) return null;
  const row = Math.min(Math.max(pos.row, 0), rows - 1);
  const col = Math.min(Math.max(pos.col, 0), cols - 1);
  switch (key) {
    case "ArrowUp":
    case "Shift+Enter":
      return { row: Math.max(row - 1, 0), col };
    case "ArrowDown":
    case "Enter":
      return { row: Math.min(row + 1, rows - 1), col };
    case "ArrowLeft":
      return { row, col: Math.max(col - 1, 0) };
    case "ArrowRight":
      return { row, col: Math.min(col + 1, cols - 1) };
    case "Home":
      return { row, col: 0 };
    case "End":
      return { row, col: cols - 1 };
    case "Tab":
      if (col < cols - 1) return { row, col: col + 1 };
      return row < rows - 1 ? { row: row + 1, col: 0 } : null;
    case "Shift+Tab":
      if (col > 0) return { row, col: col - 1 };
      return row > 0 ? { row: row - 1, col: cols - 1 } : null;
    default:
      return null;
  }
}

type GridKeyEvent = Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey" | "isComposing">;
export type GridKey = { move: GridMove } | { edit: "" } | { type: string } | { clear: true } | null;

/** What a key on the active cell (not editing) does: move, start editing, clear it, or start typing over it. */
export function gridKey(event: GridKeyEvent): GridKey {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return null;
  const { key } = event;
  if (key === "Tab") return { move: event.shiftKey ? "Shift+Tab" : "Tab" };
  if (event.shiftKey && key.length > 1) return null;
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return { move: key as GridMove };
  if (key === "Enter" || key === "F2") return { edit: "" };
  if (key === "Delete" || key === "Backspace") return { clear: true };
  if (key.length === 1 && key !== " ") return { type: key };
  return null;
}
