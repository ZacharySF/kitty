import { api } from "./api";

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

/** Live sheets, most recently edited first; `subjectId` keeps one class's. */
export function listSheets(opts: { subjectId?: number | null } = {}): Promise<SheetSummary[]> {
  const query = opts.subjectId == null ? "" : `?subject_id=${opts.subjectId}`;
  return api<{ sheets: SheetSummary[] }>(`/sheets${query}`).then(data => data.sheets);
}

/** A new sheet from `columns`, a `template`, or two text columns; `subjectId` files it under a class. */
export function createSheet(opts: { title: string; subjectId?: number | null; columns?: NewColumn[]; template?: string }): Promise<Sheet> {
  return api<Sheet>("/sheets/create", {
    title: opts.title,
    ...(opts.subjectId != null ? { subject_id: opts.subjectId } : {}),
    ...(opts.columns ? { columns: opts.columns } : {}),
    ...(opts.template ? { template: opts.template } : {}),
  });
}

/** The hash route that opens one sheet. */
export function sheetHref(id: number): string {
  return `#sheets/${id}`;
}
