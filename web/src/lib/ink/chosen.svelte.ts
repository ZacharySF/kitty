/** The nib he writes with and what his eraser takes, remembered on this computer. */
import { PENS, type Nib } from "./inks";

const kept = <T extends string>(key: string, all: readonly T[], first: T): T => {
  try { return all.find((one) => one === localStorage.getItem(key)) ?? first; } catch { return first; }
};
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* It still holds until the app closes. */ } };
/** The whole stroke it touches, or only what is under it. */
export type Eraser = "stroke" | "precise";
class Chosen {
  #nib = $state<Nib>(kept("kitty.ink.nib", PENS, "fountain"));
  #eraser = $state<Eraser>(kept("kitty.ink.eraser", ["stroke", "precise"], "stroke"));
  get nib() { return this.#nib; }
  set nib(nib: Nib) { this.#nib = nib; keep("kitty.ink.nib", nib); }
  get eraser() { return this.#eraser; }
  set eraser(eraser: Eraser) { this.#eraser = eraser; keep("kitty.ink.eraser", eraser); }
}
export const chosen = new Chosen();
