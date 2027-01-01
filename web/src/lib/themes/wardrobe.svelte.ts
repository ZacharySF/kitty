import type { ThemeTokens } from "./contract";
import { dressed } from "./worn";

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
  /** `classes`, all there are, in the colours they are shown in. */
  dress<T extends { id: number; color: string }>(classes: T[]): T[] {
    return this.#six ? dressed(classes, this.#six) : classes;
  }
}

export const wardrobe = new Wardrobe();
