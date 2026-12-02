/** What the Flashcards looks draw, from the flashcards overview and memory stats routes; pure. */
import type { MemoryStats } from "../../../flashcards/stats/types";

/** `GET /api/flashcards`'s counts: cards waiting in today's queue (`due` leaves out new cards). */
export type QueueStats = { due: number; new: number; learning: number; review: number };
/** A deck as `GET /api/flashcards` lists it; its counts take in its subdecks. */
export type DeckCount = { id: number; name: string; parent_id: number | null; archived: number; due: number; new: number };
export type Overview = { stats: QueueStats; decks: DeckCount[] };
export type QueuePart = { key: "learning" | "review" | "new"; label: string; n: number; tone: string };

/** Today's queue as the Flashcards page splits it, empty parts left out. */
export function queueParts(stats: QueueStats): QueuePart[] {
  const parts: QueuePart[] = [
    { key: "learning", label: "Learning", n: stats.learning, tone: "var(--warning)" },
    { key: "review", label: "Review", n: stats.review, tone: "var(--tile-4)" },
    { key: "new", label: "New", n: stats.new, tone: "var(--tile-2)" },
  ];
  return parts.filter((part) => part.n > 0);
}

/** Every card in today's queue, new ones too. */
export const queueTotal = (stats: QueueStats) => stats.learning + stats.review + stats.new;

/** Nothing due and nothing new waiting. */
export const caughtUp = (stats: QueueStats) => stats.due === 0 && queueTotal(stats) === 0;

/** Minutes the whole queue takes at the last month's pace (at least one); null without that pace. */
export function minutesLeft(stats: QueueStats, memory: MemoryStats | null): number | null {
  const pace = memory?.queue.seconds_per_card;
  if (!pace) return null;
  return Math.max(1, Math.round((queueTotal(stats) * pace) / 60));
}

/** Cards due tomorrow (the forecast's second day); null without a forecast. */
export function dueTomorrow(memory: MemoryStats | null): number | null {
  const day = memory?.forecast[1];
  return day ? day.review + day.learning : null;
}

/** Cards reviewed on each of the last fourteen days, today last. */
export const reviewedDays = (memory: MemoryStats | null) => (memory?.heatmap ?? []).slice(-14).map((day) => day.reviews);

/** The top-level decks in use, most due first (then by name), three at most. */
export const topDecks = <T extends DeckCount>(decks: T[]) =>
  decks
    .filter((deck) => deck.parent_id === null && !deck.archived && !deck.name.includes("::"))
    .sort((a, b) => b.due - a.due || a.name.localeCompare(b.name))
    .slice(0, 3);

/** A deck's colour on home: its place among the decks shown. */
export const deckTone = (index: number) => `var(--tile-${[4, 5, 2][index] ?? 6})`;
