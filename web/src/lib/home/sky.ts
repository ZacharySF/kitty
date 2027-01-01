import file from "./sky-around-her.json" with { type: "json" };

/** A star: where it is from the middle of the cat's feet, in px, how large, and how bright. */
export type Star = { x: number; y: number; radius: number; light: number };
/** The stars down to magnitude 6, as the file says they are drawn. */
export const SKY: readonly Star[] = file.stars.map(([x, y, magnitude]) => ({
  x, y, radius: Math.min(2.3, 0.95 + (6.6 - magnitude) * 0.42), light: Math.min(1, Math.max(0.34, 0.34 + (6.3 - magnitude) * 0.2)),
}));
