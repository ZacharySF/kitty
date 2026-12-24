/** Shapes of `/api/flashcards/*` (server/src/flashcards). */
export type Settings = {
  new_limit: number;
  review_limit: number;
  retention: number;
  learning_steps: number[];
  relearning_steps: number[];
  maximum_interval: number;
  bury_siblings: boolean;
  leech_threshold: number;
  timezone: string;
};
export type Deck = {
  id: number;
  name: string;
  parent_id: number | null;
  settings: Settings;
  archived: number;
  revision: number;
  /** Learning and review cards due now, and the new cards today's limit still allows; both with subdecks. */
  due: number;
  new: number;
};
export type Template = { name: string; front: string; back: string };
export type NoteType = { id: number; name: string; kind: string; fields: string[]; templates: Template[]; revision: number };
export type Card = {
  id: number;
  ordinal: number;
  state: string;
  due: string;
  suspended: number;
  buried_until: string | null;
  leech: number;
  revision: number;
};
export type Note = {
  id: number;
  deck_id: number;
  type_id: number;
  fields: Record<string, string>;
  tags: string[];
  archived: number;
  revision: number;
  cards: Card[];
};
export type Media = { name: string; mime: string; size: number };
export type Overview = { decks: Deck[]; types: NoteType[]; media: Media[]; stats: { total: number; due: number; new: number } };
/** The card on screen in a round; `token` is what reveals and grades it. */
export type RoundCard = { id: number; note_id: number; token: string; front: string; state: string; typed: boolean };
/** A round of cards. `cram` leaves the schedule alone and keeps its queue under `study_id`. */
export type Round = { deck_id: number; mode: "regular" | "cram"; search: string; study_id: string | null };
/** A page, card or sheet that mentions the same things (`/api/backlinks/related`). */
export type Reference = { kind: string; id: number | string; title: string; snippet: string; view: string };
