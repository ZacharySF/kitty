/** What a change says when it is done, and how to take it back. */
export type Said = { said: string; undo: () => Promise<unknown> };
/** Track's one way to change something: saves it, reloads the columns, shows its error or its Undo; false when it failed. */
export type Run = (work: () => Promise<Said | unknown>) => Promise<boolean>;
export const isSaid = (value: unknown): value is Said => typeof value === "object" && value !== null && "said" in value && "undo" in value;
