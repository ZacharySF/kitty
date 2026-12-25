import type { Card, Deck } from "./types";

/** A deck's two colours, out of the theme's six. They hang on its id, so a new or renamed deck never recolours the others. */
export function deckTones(id: number): [string, string] {
  const first = id % 6;
  const second = (first + 1 + (Math.floor(id / 6) % 5)) % 6;
  return [`var(--c${first + 1})`, `var(--c${second + 1})`];
}

/** "Physics::Circuits" by its own name. */
export const deckLeaf = (name: string) => name.split("::").at(-1) || name;
/** "Physics::Circuits" as a path: Physics › Circuits. */
export const deckPath = (name: string) => name.replaceAll("::", " › ");

/** The deck and the decks around it, outermost first. */
export function deckChain<T extends Pick<Deck, "id" | "parent_id">>(decks: readonly T[], id: number): T[] {
  const chain: T[] = [];
  for (let deck = decks.find((item) => item.id === id); deck && !chain.includes(deck); deck = decks.find((item) => item.id === deck!.parent_id)) chain.unshift(deck);
  return chain;
}

/** The share of a deck that has been learned: its cards on a review interval. */
export function known(cards: { new: number; learning: number; young: number; mature: number }): { known: number; total: number } {
  const learned = cards.young + cards.mature;
  return { known: learned, total: learned + cards.new + cards.learning };
}

const DAY = 86_400_000;
/** What a card's row says about it: one short word, and the colour of its mark. */
export function cardStatus(card: Pick<Card, "state" | "due" | "suspended" | "buried_until" | "leech">, now = Date.now()): { label: string; tone: string } {
  if (card.suspended) return { label: card.leech ? "Leech" : "Suspended", tone: card.leech ? "var(--error)" : "var(--subtle)" };
  if (card.buried_until && Date.parse(card.buried_until) > now) return { label: "Buried", tone: "var(--subtle)" };
  if (card.state === "new") return { label: "New", tone: "var(--c4)" };
  const left = Date.parse(card.due) - now;
  if (left <= 0) return { label: "Due", tone: "var(--warning)" };
  const days = Math.round(left / DAY);
  return { label: left < DAY ? "Today" : days <= 1 ? "Tomorrow" : `${days} days`, tone: card.state === "review" ? "var(--success)" : "var(--warning)" };
}

/** A field as one line of plain text. */
export const plain = (text: string) => text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
