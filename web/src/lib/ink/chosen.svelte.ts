/** The pen he writes with, the size of each tool and what his eraser takes, remembered on this computer. */
import { PENS, type Nib } from "./inks";

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* It still holds until the app closes. */ } };
const kept = <T extends string>(key: string, all: readonly T[], first: T): T => all.find((one) => one === read(key)) ?? first;
/** The whole stroke it touches, or only what is under it. */
export type Eraser = "stroke" | "precise";
/** Every pen has a size of its own, and so have the marker and the eraser. */
export type Sized = Nib | "highlighter" | "eraser";
const first = (tool: Sized) => (tool === "highlighter" ? 17 : tool === "eraser" ? 12 : 3);
function sizes(): Partial<Record<Sized, number>> {
  try {
    const found = JSON.parse(read("kitty.ink.sizes") ?? "{}") as Record<string, unknown>;
    return Object.fromEntries([...PENS, "highlighter", "eraser"].flatMap((tool) => (typeof found[tool] === "number" && found[tool] >= 1 && found[tool] <= 60 ? [[tool, found[tool]]] : [])));
  } catch { return {}; }
}
class Chosen {
  #nib = $state<Nib>(kept("kitty.ink.nib", PENS, PENS[0]));
  #eraser = $state<Eraser>(kept("kitty.ink.eraser", ["stroke", "precise"], "stroke"));
  #sizes = $state.raw(sizes());
  get nib() { return this.#nib; }
  set nib(nib: Nib) { this.#nib = nib; keep("kitty.ink.nib", nib); }
  get eraser() { return this.#eraser; }
  set eraser(eraser: Eraser) { this.#eraser = eraser; keep("kitty.ink.eraser", eraser); }
  size(tool: Sized) { return this.#sizes[tool] ?? first(tool); }
  resize(tool: Sized, size: number) { this.#sizes = { ...this.#sizes, [tool]: size }; keep("kitty.ink.sizes", JSON.stringify(this.#sizes)); }
}
export const chosen = new Chosen();
