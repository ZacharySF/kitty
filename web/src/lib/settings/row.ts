import { getContext, setContext, type Snippet } from "svelte";

/** A line of settings, for the words in it: what it is called, and where what must be known before a change is said. */
export type RowContext = {
  readonly label: string;
  /** The id of the sentence, and the sentence itself while one of its words is changed. */
  readonly id: string;
  say(sentence: (() => string) | null): void;
};
const rowKey = Symbol("settings-row");
export const provideRow = (row: RowContext) => setContext(rowKey, row);
export const useRow = () => getContext<RowContext | undefined>(rowKey);

/** What is under the one word "more" at the end of a page (More.svelte). */
export type Folds = { add(fold: Snippet): () => void };
const foldsKey = Symbol("settings-folds");
export const provideFolds = (folds: Folds) => setContext(foldsKey, folds);
export const useFolds = () => getContext<Folds | undefined>(foldsKey);
