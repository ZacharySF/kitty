import type { Component } from "svelte";
import type { AnyView } from "../workspace";
import Agents from "./cards/Agents.svelte";
import Applications from "./cards/Applications.svelte";
import Flashcards from "./cards/Flashcards.svelte";
import Goals from "./cards/Goals.svelte";
import Jobs from "./cards/Jobs.svelte";
import Note from "./cards/Note.svelte";
import Study from "./cards/Study.svelte";
import Today from "./cards/Today.svelte";
import Todo from "./cards/Todo.svelte";
import type { Card } from "./modes";

/** `rows`: how many rows of a list the card has room for. */
export type CardProps = { card: Card; rows: number; revision: number; onview: (view: AnyView) => void; onopenjob: (id: number) => void };
/** Each card's own component, by its id (modes.ts lists them). */
export const CARD_VIEWS: Record<Card["id"], Component<CardProps>> = {
  today: Today, todo: Todo, note: Note, study: Study, flashcards: Flashcards, goals: Goals, jobs: Jobs, applications: Applications, agents: Agents,
};
