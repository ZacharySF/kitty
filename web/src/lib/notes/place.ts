/**
 * Notes is one place: one list of everything written, and what is open beside it (NotesPlace.svelte). What is open is
 * one item of one kind, and the route names it: `#notes/12`, `#sheets/3`.
 */
import { readable } from "../blockText.ts";

export const NOTE_KINDS = ["notes", "quick-notes", "sheets", "schema", "documents"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export const isNoteKind = (view: string): view is NoteKind => (NOTE_KINDS as readonly string[]).includes(view);

/** What NotesPlace gives the page of a kind. A page has no list, picker, title bar, New or Delete of its own. */
export type KindProps = {
  /** Which one to show; null: its newest, or a quiet empty state. */
  open: number | null;
  /** With `open` null: make a new one at once instead of showing the newest. */
  fresh?: boolean;
  /** Another one shows (first load, created, imported), or none does. */
  onopened: (id: number | null, title: string) => void;
  /** The open one's title or time changed: the list reads it again. */
  onchanged: () => void;
};
/** What the page of a kind exports. */
export type KindPage = {
  /** Makes a new one and shows it. */
  create: () => Promise<void>;
  /** Saves what is pending, before another item or page takes its place; false when it could not. */
  flush: () => Promise<boolean>;
  /** Lets go of what could not be saved. */
  discard: () => void | Promise<void>;
  hasUnsavedChanges: () => boolean;
};

/** One row of the list, whatever its kind. */
export type NoteItem = {
  kind: NoteKind;
  id: number;
  /** As it is said on screen (`shownTitle`). */
  title: string;
  /** The start of its text, or what it holds ("9 rows"). */
  text: string;
  /** When it last changed, as the server writes it. */
  at: string;
  revision: number;
  /** Its class and its notebook, where it has them. */
  subject: number | null;
  notebook: number | null;
  /** Null for a kind that cannot be a favourite. */
  favourite: boolean | null;
};
/** `notes/12`: an item's address, and its key in the list. */
export const itemKey = (item: { kind: NoteKind; id: number }) => `${item.kind}/${item.id}`;
/** The kind a root block (`page`, `sheet`…) is shown as. */
export const ROOT_KINDS: Record<string, NoteKind> = { page: "notes", quick_note: "quick-notes", sheet: "sheets", document: "documents" };

/** What each kind is among the root blocks, and to Trash. A map is none, and goes there as "map". */
export const BLOCK_ROOTS: Record<NoteKind, string> = { notes: "page", "quick-notes": "quick_note", sheets: "sheet", schema: "map", documents: "document" };

/** GET /api/notes, /quick-notes, /sheets, /schema and /documents: what the list reads of each. */
export type PageSummary = { id: number; notebook_id: number; title: string; revision: number; updated_at: string; subject_id?: number | null; favorite?: boolean | number; snippet?: string };
export type Notebook = { id: number; title: string; subject: string; project: string; folder_id: number | null; revision: number };
export type Folder = { id: number; title: string; parent_id: number | null; revision: number };
export type Listings = {
  pages: PageSummary[];
  quick: { id: number; body: string; pinned: boolean; subject_id: number | null; revision: number; updated_at: string }[];
  sheets: { id: number; title: string; row_count: number; subject_id: number | null; revision: number; updated_at: string }[];
  maps: { id: number; title: string; revision: number; updated_at: string; topics?: number; snippet?: string }[];
  documents: { id: number; title: string; notebook_id: number | null; revision: number; updated_at: string; snippet?: string }[];
};

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Text as one line of a list reads: links as their words, without list marks. */
const plain = (text: string) => readable(text.replace(/^\s*(?:[-+*]|\d+[.)])\s+/gm, "")).replace(/\s+/g, " ").trim();
const counted = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

/** A day's page is stored under its date and called by it: "Wednesday, December 23". */
export function shownTitle(title: string, now = new Date()): string {
  const day = DAY.exec(title.trim());
  if (!day) return title;
  const date = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
  return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}
/** Today as a daily page is named. */
export const dayOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** Everything written, newest first. */
export function itemsOf(lists: Listings, now = new Date()): NoteItem[] {
  const lines = (body: string) => body.split("\n").map(plain).filter(Boolean);
  /** A map's topics after the one in its middle, which is its name. */
  const topics = (title: string, names: string) => (names === title ? "" : names.startsWith(`${title}, `) ? names.slice(title.length + 2) : names);
  return [
    ...lists.pages.map((page): NoteItem => ({ kind: "notes", id: page.id, title: shownTitle(page.title, now), text: plain(page.snippet ?? ""), at: page.updated_at,
      revision: page.revision, subject: page.subject_id ?? null, notebook: page.notebook_id, favourite: Boolean(page.favorite) })),
    ...lists.quick.map((note): NoteItem => ({ kind: "quick-notes", id: note.id, title: (lines(note.body)[0] ?? "Empty note").slice(0, 80), text: lines(note.body).slice(1).join(" ").slice(0, 140),
      at: note.updated_at, revision: note.revision, subject: note.subject_id, notebook: null, favourite: note.pinned })),
    ...lists.sheets.map((sheet): NoteItem => ({ kind: "sheets", id: sheet.id, title: shownTitle(sheet.title, now), text: counted(sheet.row_count, "row"), at: sheet.updated_at,
      revision: sheet.revision, subject: sheet.subject_id, notebook: null, favourite: null })),
    ...lists.maps.map((map): NoteItem => ({ kind: "schema", id: map.id, title: shownTitle(map.title, now), text: [map.topics === undefined ? "" : counted(map.topics, "topic"), topics(map.title, plain(map.snippet ?? ""))].filter(Boolean).join(" · "),
      at: map.updated_at, revision: map.revision, subject: null, notebook: null, favourite: null })),
    ...lists.documents.map((item): NoteItem => ({ kind: "documents", id: item.id, title: shownTitle(item.title, now), text: plain(item.snippet ?? "").replace(/[#*_>`]/g, "").trim(), at: item.updated_at,
      revision: item.revision, subject: null, notebook: item.notebook_id, favourite: null })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** What the list shows: everything, one kind, or one notebook. */
export type NoteFilter = "all" | NoteKind | { notebook: number };
export const inFilter = (item: NoteItem, filter: NoteFilter) => filter === "all" || (typeof filter === "string" ? item.kind === filter : item.notebook === filter.notebook);

/** Whether every word typed is in its title or its text. */
export function matches(item: NoteItem, query: string): boolean {
  const text = `${item.title} ${item.text}`.toLocaleLowerCase();
  return query.toLocaleLowerCase().split(/\s+/).every((word) => text.includes(word));
}

const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const daysAgo = (at: Date, now: Date) => Math.round((midnight(now) - midnight(at)) / 86_400_000);

/** The list under its headings: favourites, today, yesterday, earlier this week, then months. */
export function groupsOf(items: NoteItem[], now = new Date()): { label: string; items: NoteItem[] }[] {
  const groups = new Map<string, NoteItem[]>();
  const add = (label: string, item: NoteItem) => { const group = groups.get(label); if (group) group.push(item); else groups.set(label, [item]); };
  for (const item of items) if (item.favourite) add("Favourites", item);
  for (const item of items) {
    if (item.favourite) continue;
    const at = new Date(item.at), days = daysAgo(at, now);
    add(days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? "Earlier this week"
      : at.toLocaleDateString("en-US", { month: "long", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) }), item);
  }
  return [...groups].map(([label, group]) => ({ label, items: group }));
}
/** When it changed, as short as its distance allows. */
export function shortTime(value: string, now = new Date()): string {
  const at = new Date(value), days = daysAgo(at, now);
  if (days <= 0) return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (days < 7) return at.toLocaleDateString("en-US", { weekday: "short" });
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}
/** "December 23, 2026 at 7:04 PM": when what is open was last changed, above it. */
export const editedAt = (value: string) => {
  const at = new Date(value);
  return `${at.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })} at ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
};
