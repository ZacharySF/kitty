/** Letter paper with his ink on it leaves the app: as a PDF, or to the printer. */
import { api, apiFetch } from "../api";
import { awaitImport } from "../notes/importFile";
import { downloadBlob, type Sheet } from "../notesCanvas";

/** `pages` as one PDF on `paper`; it is made on this computer. */
export async function pdfOf(paper: string, pages: Sheet[]): Promise<Blob> {
  const { id } = await awaitImport<{ id: string }>(await api("/notes/slides/export", { paper, pages }));
  const response = await apiFetch(`/notes/slides/export/${id}`);
  if (!response.ok) throw new Error("The export was lost; try again");
  return response.blob();
}
export async function saveLetter(name: string, sheet: Sheet): Promise<void> {
  downloadBlob(await pdfOf("#ffffff", [sheet]), `${name.replace(/[^a-zA-Z0-9 _-]/g, "") || "Formulas"}.pdf`);
}
/** Prints the letter page alone: everything else of the window stays off the paper. */
export function printLetter({ ink }: Sheet): void {
  const page = document.createElement("div"), style = document.createElement("style");
  page.className = "kitty-print";
  page.innerHTML = ink;
  style.textContent = ".kitty-print { display: none } @page { size: letter; margin: 0 } @media print { html, body { background: #fff !important } body > :not(.kitty-print) { display: none !important } .kitty-print { display: block; position: absolute; inset: 0 } .kitty-print svg { display: block; width: 8.5in; height: 11in } }";
  document.body.append(style, page);
  window.addEventListener("afterprint", () => { page.remove(); style.remove(); }, { once: true });
  window.print();
}
