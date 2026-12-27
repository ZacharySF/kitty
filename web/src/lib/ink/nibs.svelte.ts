/** The nib he writes with, remembered on this computer. */
import { PENS, type Nib } from "./inks";

const KEY = "kitty.ink.nib";
function saved(): Nib {
  try { return PENS.find((nib) => nib === localStorage.getItem(KEY)) ?? "fountain"; } catch { return "fountain"; }
}
class Nibs {
  chosen = $state<Nib>(saved());
  choose(nib: Nib) {
    this.chosen = nib;
    try { localStorage.setItem(KEY, nib); } catch { /* It still writes with it. */ }
  }
}
export const nibs = new Nibs();
