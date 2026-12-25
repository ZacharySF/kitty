import { safeHref } from "../blockText.ts";
import type { NoteKind } from "../notes/place.ts";
import { searchPages } from "../places.ts";
import { viewEnabled, type AnyView, type Externals, type NavItem } from "../workspace.ts";
import { arrange, COLUMNS, type Item, type Size } from "./board.ts";
import { shownCards, type Card, type HomeMode } from "./modes.ts";

/**
 * What stands on Home's board, each known by its id: the question with Rika's field (`ask`, always there), a card of
 * Home's own (`today`), something written (`page-12`, `quick-3`), or a way to a page (`go-calendar`). Pure.
 */
export type Piece = { id: string; label: string; size: Size; least: Size } & (
  | { kind: "ask" }
  | { kind: "card"; card: Card }
  /** `item` is null for a note that has no words yet. */
  | { kind: "written"; view: NoteKind; item: number | null; tone: readonly [number, number] }
  | { kind: "go"; page: NavItem }
);
export const ASK = "ask";
/** What a way to a page or a site takes. */
export const SHORTCUT: Size = { w: 10, h: 4 };
/** A note being written that is not stored yet. */
export const NEW_NOTE = "quick-new";

const WRITTEN = {
  page: { view: "notes", label: "Page", tone: [3, 2] },
  quick: { view: "quick-notes", label: "Note", tone: [5, 6] },
  sheet: { view: "sheets", label: "Sheet", tone: [4, 1] },
  map: { view: "schema", label: "Map", tone: [2, 4] },
  document: { view: "documents", label: "Document", tone: [6, 5] },
} as const satisfies Record<string, { view: NoteKind; label: string; tone: readonly [number, number] }>;
type Word = keyof typeof WRITTEN;

const wordOf = (view: NoteKind) => (Object.keys(WRITTEN) as Word[]).find((word) => WRITTEN[word].view === view)!;
export const writtenId = (view: NoteKind, item: number) => `${wordOf(view)}-${item}`;
export const writtenLabel = (view: NoteKind): string => WRITTEN[wordOf(view)].label;
/** An add-on's page has slashes in its name, which an id cannot. */
export const pageId = (view: AnyView) => `go-${view.replaceAll("/", "-")}`;

/** A note that is one line with a web address at its end is a way there, by the name before it or by its site. */
export function linkOf(text: string): { href: string; label: string } | null {
  const [, name, address] = /^(?:(.*\S)\s+)?((?:https?:\/\/|www\.)\S+)$/i.exec(text.trim()) ?? [];
  const href = safeHref(address?.replace(/^www\./i, "https://www."));
  return href ? { href: new URL(href).href, label: name ?? new URL(href).hostname.replace(/^www\./, "") } : null;
}

/** What `id` stands for; null for what this rika! does not know or whose module is off. */
export function pieceOf(id: string, enabled: readonly string[], external: Externals): Piece | null {
  if (id === ASK) return { id, label: "Ask Rika", kind: "ask", size: { w: COLUMNS, h: 13 }, least: { w: 24, h: 11 } };
  const [card] = shownCards([id], enabled);
  if (card) return { id, label: card.label, kind: "card", card, size: { w: 16, h: 14 }, least: { w: 9, h: 6 } };
  const [, word, item] = /^([a-z]+)-(\d+|new)$/.exec(id) ?? [];
  if (word && Object.hasOwn(WRITTEN, word)) {
    const { view, label, tone } = WRITTEN[word as Word];
    if (!viewEnabled(view, enabled)) return null;
    const note = view === "quick-notes";
    return { id, label, kind: "written", view, item: item === "new" ? null : Number(item), tone, size: note ? { w: 12, h: 9 } : { w: 16, h: 14 }, least: note ? { w: 5, h: 3 } : { w: 9, h: 5 } };
  }
  const page = searchPages(enabled, external).find((one) => pageId(one.id) === id);
  return page ? { id, label: page.label, kind: "go", page, size: SHORTCUT, least: { w: 5, h: 3 } } : null;
}
export function piecesOf(mode: Pick<HomeMode, "cards">, enabled: readonly string[], external: Externals): Piece[] {
  return [ASK, ...mode.cards.filter((id) => id !== ASK)].flatMap((id) => pieceOf(id, enabled, external) ?? []);
}
/** Where every piece stands: its saved place, or the first that is free. */
export function boardOf(pieces: readonly Piece[], places: HomeMode["places"] = {}): Item[] {
  return arrange(pieces.map((piece) => piece.id), places, (id) => pieces.find((piece) => piece.id === id)!.size);
}
