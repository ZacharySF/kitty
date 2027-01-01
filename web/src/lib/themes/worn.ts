import { lch } from "./colour.ts";

/**
 * In a theme that dresses the classes too (`wears`, contract.ts) a class is shown in one of the theme's six colours in
 * place of its own. The six stand in one order in every such theme: for white, yellow, pink, violet, green and blue.
 */
const PLACES = ["#f2f2f2", "#f3d27a", "#ee9ab0", "#b9b0f0", "#86cbb0", "#8ab4f8"].map(seen);

function seen(colour: string) {
  const [light, chroma, hue] = lch(parseInt(colour.slice(1, 3), 16), parseInt(colour.slice(3, 5), 16), parseInt(colour.slice(5, 7), 16));
  return { light, hue, grey: chroma < 0.04 };
}
/** How badly a colour sits in a place: by the way round the ring of hues; a grey anywhere but in white's comes last. */
function strain(own: ReturnType<typeof seen>, place: ReturnType<typeof seen>): number {
  if (own.grey || place.grey) return own.grey && place.grey ? 1 - own.light : 2 - own.light;
  const apart = Math.abs(own.hue - place.hue);
  return (Math.min(apart, 360 - apart) / 180) ** 2;
}

/**
 * The colour of `graph` each class is shown in, for the classes' `own` colours (`#rrggbb`) in their order: one each while
 * there are six or fewer, all of them together as near their own hues as can be. Every further six begin anew, so a
 * class that is added changes none before it.
 */
export function wornColours(own: readonly string[], graph: readonly string[]): string[] {
  const worn: string[] = [];
  for (let start = 0; start < own.length; start += PLACES.length) {
    const six = own.slice(start, start + PLACES.length).map(seen);
    let best: number[] = [], least = Infinity;
    const sit = (taken: number[], sum: number) => {
      if (sum >= least) return;
      if (taken.length === six.length) return void ((best = taken), (least = sum));
      // The nearest first: of two classes alike the earlier one has it.
      const own = six[taken.length], near = PLACES.map((place, n) => [strain(own, place), n]).sort(([a], [b]) => a - b);
      for (const [more, n] of near) if (!taken.includes(n)) sit([...taken, n], sum + more);
    };
    sit([], 0);
    worn.push(...best.map((n) => graph[n]));
  }
  return worn;
}

/** The colour of `graph` a thing with a colour of its own (`#rrggbb`) and no class is shown in: the one a class of that colour alone would have. */
export const wornColour = (own: string, graph: readonly string[]): string => wornColours([own], graph)[0];

/** `classes`, all there are, in the colours of `graph` they are shown in. The oldest choose first, wherever the list comes from. */
export function dressed<T extends { id: number; color: string }>(classes: readonly T[], graph: readonly string[]): T[] {
  const oldest = [...classes].sort((a, b) => a.id - b.id), worn = wornColours(oldest.map((one) => one.color), graph);
  const color = new Map(oldest.map((one, n) => [one.id, worn[n]]));
  return classes.map((one) => ({ ...one, color: color.get(one.id)! }));
}
