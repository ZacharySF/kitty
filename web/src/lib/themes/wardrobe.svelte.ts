import type { ThemeTokens } from "./contract";
import { wornColours } from "./worn";

/**
 * How the classes are shown in the theme worn now: in some themes (`wears`, contract.ts) in one of its six colours. Shown
 * only: what is saved, and what a class's own settings show, is the colour he gave it. Reactive, like the theme.
 */
class Wardrobe {
  #six = $state.raw<ThemeTokens["graph"] | null>(null);

  /** The theme that is put on. */
  wear({ wears, graph }: ThemeTokens): void {
    this.#six = wears ? graph : null;
  }
  /** `classes`, all there are, in the colours they are shown in. The oldest choose first, wherever the list comes from. */
  dress<T extends { id: number; color: string }>(classes: T[]): T[] {
    const six = this.#six;
    if (!six || !classes.length) return classes;
    const oldest = [...classes].sort((a, b) => a.id - b.id), worn = wornColours(oldest.map((one) => one.color), six);
    const color = new Map(oldest.map((one, n) => [one.id, worn[n]]));
    return classes.map((one) => ({ ...one, color: color.get(one.id)! }));
  }
}

export const wardrobe = new Wardrobe();
