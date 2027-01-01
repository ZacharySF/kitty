import type { ThemeTokens } from "./contract";
import { dressed, wornColour } from "./worn";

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
  /** A colour an event was given by itself, as an imported timetable's are, in the one it is shown in. */
  tint(colour: string): string {
    return this.#six && /^#[\da-f]{6}$/i.test(colour) ? wornColour(colour, this.#six) : colour;
  }
}

export const wardrobe = new Wardrobe();
