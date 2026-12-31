/**
 * `GET /api/search` (the full-text index, kitty.core.search): its hits, what each one is
 * called in the search's list, and where opening it goes. Pure, so node tests cover it.
 */
import { wallParts } from "./calendar/dates.ts";
import type { View } from "./workspace";

/** `[text, is_hit]` runs: the server marks the matched words; the UI wraps them in `<mark>`. */
export type Segment = [string, boolean];
export type SearchHit = {
  kind: string;
  id: number | string;
  title: string;
  title_marks: Segment[];
  snippet: Segment[];
  view: View;
  match: "word" | "substring";
  /** An event or a to-do: when it is (a series: its next one), "" for none, and what gives it its colour. */
  when?: { at: string } & Paint;
};
/** What gives a thing its colour (calendar/palette.ts). */
export type Paint = { calendar_id?: string; subject_id?: number | null; color?: string | null };
/** `hand`: the pages it was written on by hand, while Settings → Rika → Handwriting is on (server/src/notes/hand.rs). */
export type SearchResult = { query: string; hits: SearchHit[]; total: number; truncated: boolean; hand?: { line: number; page: number; title: string; text: string }[] };

const KINDS: Record<string, { label: string; icon: string }> = {
  note_page: { label: "Note", icon: "notes" },
  document: { label: "Document", icon: "notes" },
  quick_note: { label: "Quick note", icon: "quick-notes" },
  sheet: { label: "Sheet", icon: "sheets" },
  tag: { label: "Tag", icon: "favorites" },
  study_subject: { label: "Class", icon: "study" },
  calendar_event: { label: "Event", icon: "calendar" },
  calendar_task: { label: "Task", icon: "calendar" },
  flashcard_deck: { label: "Deck", icon: "flashcards" },
  flashcard_note: { label: "Card", icon: "flashcards" },
  job: { label: "Job", icon: "jobs" },
};

/** `limit` hits; events of one name come once, as the next of them. */
export function searchPath(text: string, limit: number): string {
  return `/search?q=${encodeURIComponent(text)}&limit=${limit}&once=1`;
}

export function hitLabel(hit: SearchHit): string {
  return KINDS[hit.kind]?.label ?? "Result";
}

export function hitIcon(hit: SearchHit): string {
  return KINDS[hit.kind]?.icon ?? "notes";
}

/** The day an event or a to-do is on, here; "" for anything else. */
export function hitDay({ when }: SearchHit): string {
  const at = when?.at ?? "";
  return at.length > 10 ? wallParts(at, Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC").date : at;
}
/** A class has its own colour, a to-do its class's, an event that of what it belongs to. */
export const hitPaint = ({ kind, id, when }: SearchHit): Paint | undefined =>
  kind === "study_subject" ? { subject_id: Number(id) } : kind === "calendar_task" ? { subject_id: when?.subject_id } : when;

/** The plain text of marked runs (what the option is announced as). */
export function plain(segments: Segment[]): string {
  return segments.map(([text]) => text).join("");
}

/** Snippet runs with whitespace collapsed, for one line under the title. */
export function oneLine(segments: Segment[]): Segment[] {
  return segments.map(([text, hit]) => [text.replace(/\s+/g, " "), hit] as Segment).filter(([text]) => text.length > 0);
}

/**
 * Where a hit opens: `job` for the job drawer, `hash` for a deep link (a page or a sheet, the settings
 * page of a tag or a class, a day of the calendar), `view` otherwise; `storage` is a session key the target view reads on
 * mount (a flashcard note).
 */
export function hitTarget(hit: SearchHit):
  | { job: number }
  | { hash: string }
  | { view: View; storage?: [string, string] } {
  if (hit.kind === "job") return { job: Number(hit.id) };
  const day = hitDay(hit);
  if (day) return { hash: `#calendar/${day}` };
  if (["note_page", "quick_note", "sheet", "document"].includes(hit.kind)) return { hash: `#${hit.view}/${hit.id}` };
  if (["tag", "study_subject"].includes(hit.kind)) return { hash: "#settings/advanced" };
  if (hit.kind === "flashcard_note") return { view: "flashcards", storage: ["kitty.flashcards.open-note", String(hit.id)] };
  return { view: hit.view };
}

/**
 * One line of what was found. `rank` is how well its name fits what was typed (`nameRank`); a found record has none. `id`
 * says which line it is while others come and go around it.
 */
export type Row = { group: "Pages" | "Your things" | "Actions"; id: string; label: string; meta: string; icon: string; run: () => void; marks: Segment[]; snippet?: Segment[]; rank?: number; /** The day it is on. */ day?: string; paint?: Paint };

/** One program, file or folder of this computer (`GET /api/computer`, server/src/computer): `place` is the folder it lies in, and `open` what `POST /api/computer/open` takes. */
export type ComputerHit = { kind: "program" | "folder" | "file"; name: string; place: string; open: string };
const PICTURE = /\.(?:png|jpe?g|gif|webp|svg|bmp|heic|avif)$/i;
export const computerIcon = ({ kind, name }: ComputerHit): string => (kind === "program" ? "program" : kind === "folder" ? "folder" : PICTURE.test(name) ? "picture" : "documents");
/** Where it lies, as short as says something: the last two folders. */
export const computerPlace = ({ kind, place }: ComputerHit): string => (kind === "program" ? "Program" : place.split("/").slice(-2).join("/"));

/** How well a name fits: 0 it starts with the text, 1 one of its words does, 2 it holds it, -1 not at all. */
export function nameRank(name: string, text: string): number {
  const low = name.toLowerCase();
  if (low.startsWith(text)) return 0;
  if (low.split(/\s+/).some((word) => word.startsWith(text))) return 1;
  return low.includes(text) ? 2 : -1;
}

/** The name with the typed letters marked, where a match of `nameRank` found them. */
export function markName(name: string, text: string): Segment[] {
  const low = name.toLowerCase();
  const starts = [0, ...[...low.matchAll(/\s+/g)].map((gap) => gap.index + gap[0].length)];
  const at = starts.find((start) => low.startsWith(text, start)) ?? low.indexOf(text);
  if (at < 0 || !text) return [[name, false]];
  return ([[name.slice(0, at), false], [name.slice(at, at + text.length), true], [name.slice(at + text.length), false]] as Segment[]).filter(([part]) => part);
}

/** A record found by its words sits between a name that starts with the text and one that only holds it. */
const FOUND = 1.5;
/**
 * At most `limit` rows in groups, the group with the best match first. Within a group the best comes first; every group
 * keeps a share, so pages never crowd out your notes.
 */
export function searchGroups(rows: Row[], limit: number): { label: Row["group"]; rows: Row[] }[] {
  const score = (row: Row) => row.rank ?? FOUND;
  const groups = (["Pages", "Actions", "Your things"] as const)
    .map((label) => ({ label, rows: rows.filter((row) => row.group === label && score(row) >= 0).sort((a, b) => score(a) - score(b)) }))
    .filter((group) => group.rows.length)
    .sort((a, b) => score(a.rows[0]) - score(b.rows[0]));
  const share = Math.ceil(limit / Math.max(1, groups.length));
  let left = limit;
  const kept = groups.map((group) => {
    const count = Math.min(group.rows.length, share, left);
    left -= count;
    return count;
  });
  return groups.map((group, index) => {
    const more = Math.min(left, group.rows.length - kept[index]);
    left -= more;
    return { label: group.label, rows: group.rows.slice(0, kept[index] + more) };
  }).filter((group) => group.rows.length);
}
