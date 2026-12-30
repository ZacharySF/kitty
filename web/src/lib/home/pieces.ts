import { safeHref } from "../blockText.ts";
import type { NoteKind } from "../notes/place.ts";
import { searchPages } from "../places.ts";
import { navigation, noteLink, viewEnabled, viewFromHash, type AnyView, type Externals, type NavItem } from "../workspace.ts";
import { arrange, COLUMNS, ROW, WIDE, type Item, type Size } from "./board.ts";
import { shownCards, type Card, type HomeMode } from "./modes.ts";

/**
 * What stands on Home's board, each known by its id: the question with Rika's field (`ask`, always there), a card of
 * Home's own (`today`), something written (`page-12`, `quick-3`), a picture (`image-` and its number in Notes), or a way
 * to a page (`go-calendar`). Pure.
 */
export type Piece = { id: string; label: string; size: Size; least: Size } & (
  | { kind: "ask" }
  | { kind: "card"; card: Card }
  /** `item` is null for a note that has no words yet. */
  | { kind: "written"; view: NoteKind; item: number | null; tone: readonly [number, number] }
  /** `image` is null while it is on its way to being stored. */
  | { kind: "picture"; image: string | null }
  | { kind: "go"; page: NavItem }
);
export const ASK = "ask";
/** The question stands in the middle, as wide as its field needs: there is room beside it, and it can go to either side. */
const ASK_PLACE = [8, 0, 32, 13];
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
export const pictureId = (image: string) => `image-${image}`;
/** What a picture of so many pixels takes, in its own proportions: at most a third of the board across, and a window's height.
 *  `wide`: how many rows a column is wide. */
export function pictureSize(width: number, height: number, wide = WIDE): Size {
  const rows = (height / width) * wide;
  const w = Math.max(4, Math.min(16, Math.round(18 / rows), Math.ceil(width / (ROW * wide))));
  return { w, h: Math.max(3, Math.round(w * rows)) };
}
/** An add-on's page has slashes in its name, which an id cannot. */
export const pageId = (view: AnyView) => `go-${view.replaceAll("/", "-")}`;

/** What one of the app's own addresses (`calendar`, `notes/12`) is on the board; null for Home and for none. */
export function addressId(hash: string): string | null {
  const link = noteLink(hash);
  if (link && typeof link.id === "number") return writtenId(link.view, link.id);
  const view = viewFromHash(hash);
  return view && view !== "today" ? pageId(view) : null;
}

/** A note that is one line with a web address at its end is a way there, by the name before it or by its site. */
export function linkOf(text: string): { href: string; label: string } | null {
  const [, name, address] = /^(?:(.*\S)\s+)?((?:https?:\/\/|www\.)\S+)$/i.exec(text.trim()) ?? [];
  const href = safeHref(address?.replace(/^www\./i, "https://www."));
  return href ? { href: new URL(href).href, label: name ?? new URL(href).hostname.replace(/^www\./, "") } : null;
}

/** What `id` stands for; null for what this rika! does not know or whose module is off. */
export function pieceOf(id: string, enabled: readonly string[], external: Externals): Piece | null {
  if (id === ASK) return { id, label: "Ask Rika", kind: "ask", size: { w: ASK_PLACE[2], h: ASK_PLACE[3] }, least: { w: 24, h: 11 } };
  const [card] = shownCards([id], enabled);
  if (card) return { id, label: card.label, kind: "card", card, size: { w: 16, h: 14 }, least: { w: 9, h: 6 } };
  const [, word, item] = /^([a-z]+)-(\d+|new)$/.exec(id) ?? [];
  if (word && Object.hasOwn(WRITTEN, word)) {
    const { view, label, tone } = WRITTEN[word as Word];
    if (!viewEnabled(view, enabled)) return null;
    const note = view === "quick-notes";
    return { id, label, kind: "written", view, item: item === "new" ? null : Number(item), tone, size: note ? { w: 12, h: 9 } : { w: 16, h: 14 }, least: note ? { w: 5, h: 3 } : { w: 9, h: 5 } };
  }
  const [picture, image = null] = /^image-(?:([0-9a-f]{32})|new-\d+)$/.exec(id) ?? [];
  if (picture) return viewEnabled("notes", enabled) ? { id, label: "Picture", kind: "picture", image, size: { w: 12, h: 12 }, least: { w: 4, h: 3 } } : null;
  const page = searchPages(enabled, external).find((one) => pageId(one.id) === id);
  return page ? { id, label: page.label, kind: "go", page, size: SHORTCUT, least: { w: 5, h: 3 } } : null;
}
export function piecesOf(mode: Pick<HomeMode, "cards">, enabled: readonly string[], external: Externals): Piece[] {
  return [ASK, ...mode.cards.filter((id) => id !== ASK)].flatMap((id) => pieceOf(id, enabled, external) ?? []);
}
const EVERY_MODULE = [...new Set(navigation.flatMap((item) => item.module ?? []))];
/** A mode's pieces and where each stands. The place given to one whose module is off stays empty (`off`), so nothing moves into it. */
export function standing(mode: Pick<HomeMode, "cards" | "places">, enabled: readonly string[], external: Externals): { pieces: Piece[]; items: Item[]; off: Item[] } {
  const pieces = piecesOf(mode, enabled, external);
  const on = new Set(pieces.map((piece) => piece.id));
  const off = piecesOf({ cards: mode.cards.filter((id) => mode.places?.[id] && !on.has(id)) }, EVERY_MODULE, external).filter((piece) => !on.has(piece.id));
  const items = boardOf([...pieces, ...off], mode.places);
  return { pieces, items: items.slice(0, pieces.length), off: items.slice(pieces.length) };
}
/** Where every piece stands: its saved place, or the first that is free. */
export function boardOf(pieces: readonly Piece[], places: HomeMode["places"] = {}): Item[] {
  const [x, y, w, h] = places[ASK] ?? ASK_PLACE;
  // The question was as wide as the board at first, and is saved so on boards arranged then.
  const ask = x === 0 && w === COLUMNS && h === ASK_PLACE[3] ? [ASK_PLACE[0], y, ASK_PLACE[2], h] : [x, y, w, h];
  return arrange(pieces.map((piece) => piece.id), { ...places, [ASK]: ask }, (id) => pieces.find((piece) => piece.id === id)!.size);
}
