import { api } from "../api";
import type { onBlockChange } from "../live";
import { listQuickNotes } from "../quickNotes";
import { listSheets } from "../sheets";
import { itemsOf, type Folder, type Listings, type NoteItem, type NoteKind, type Notebook, type PageSummary } from "./place";

/** What the notes' settings hold (GET /api/notes). */
export type NotePreferences = { allow_ai: boolean; retention_days: number; revision: number };

/** Everything written, read from the server kind by kind and again whenever one changes. */
export class Written {
  lists = $state.raw<Listings>({ pages: [], quick: [], sheets: [], maps: [], documents: [] });
  notebooks = $state.raw<Notebook[]>([]);
  folders = $state.raw<Folder[]>([]);
  preferences = $state<NotePreferences>({ allow_ai: false, retention_days: 30, revision: 1 });
  ready = $state(false);
  /** Why a kind could not be read, until it is. */
  #failed = $state.raw<Partial<Record<NoteKind, string>>>({});
  error = $derived(Object.values(this.#failed)[0] ?? "");
  /** Moves the days on ("Today" becomes "Yesterday") while the app stays open. */
  now = $state.raw(new Date());
  items = $derived(itemsOf(this.lists, this.now));

  async load(kind: NoteKind): Promise<void> {
    try {
      if (kind === "notes") {
        const data = await api<{ pages: PageSummary[]; notebooks: Notebook[]; folders: Folder[]; preferences: NotePreferences }>("/notes");
        this.notebooks = data.notebooks;
        this.folders = data.folders;
        this.preferences = data.preferences;
        this.lists = { ...this.lists, pages: data.pages };
      } else if (kind === "quick-notes") { const quick = await listQuickNotes(); this.lists = { ...this.lists, quick }; }
      else if (kind === "sheets") { const sheets = await listSheets(); this.lists = { ...this.lists, sheets }; }
      else if (kind === "schema") { const { maps } = await api<{ maps: Listings["maps"] }>("/schema"); this.lists = { ...this.lists, maps }; }
      else { const { documents } = await api<{ documents: Listings["documents"] }>("/documents"); this.lists = { ...this.lists, documents }; }
      if (this.#failed[kind]) { const { [kind]: _, ...rest } = this.#failed; this.#failed = rest; }
    } catch (cause) { this.#failed = { ...this.#failed, [kind]: (cause as Error).message }; }
  }
  dismiss() { this.#failed = {}; }
  /** Rows for things the search found that are not among the lists, which end at 500 pages and 500 documents. */
  async missing(query: string, hits: { view: string; id: number }[]): Promise<NoteItem[]> {
    const lost = hits.filter((hit) => !this.items.some((item) => item.kind === hit.view && item.id === hit.id));
    const documents = await Promise.all(lost.filter((hit) => hit.view === "documents").map((hit) => api<Listings["documents"][number] & { content: string }>(`/documents/${hit.id}`)));
    const pages = lost.some((hit) => hit.view === "notes") ? (await api<{ pages: PageSummary[] }>(`/notes?search=${encodeURIComponent(query)}`)).pages : [];
    return itemsOf({ pages: pages.filter((page) => lost.some((hit) => hit.view === "notes" && hit.id === page.id)), quick: [], sheets: [], maps: [],
      documents: documents.map((one) => ({ ...one, snippet: one.content.slice(0, 200) })) }, this.now);
  }
  async loadAll(): Promise<void> {
    this.now = new Date();
    await Promise.all((["notes", "quick-notes", "sheets", "schema", "documents"] as const).map((kind) => this.load(kind)));
    this.ready = true;
  }
  /** Reads what any window changes, shortly after it settles; returns the end of it. */
  follow(changes: typeof onBlockChange): () => void {
    const due = new Set<NoteKind>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const kinds: Record<string, NoteKind> = { page: "notes", quick_note: "quick-notes", sheet: "sheets", document: "documents" };
    const stop = changes((change) => {
      if (!change) return void this.loadAll();
      const kind = kinds[change.root?.type ?? ""];
      if (!kind) return;
      due.add(kind);
      clearTimeout(timer);
      timer = setTimeout(() => { for (const one of due) void this.load(one); due.clear(); }, 300);
    });
    const focus = () => void this.loadAll();
    window.addEventListener("focus", focus);
    return () => { clearTimeout(timer); stop(); window.removeEventListener("focus", focus); };
  }
}
