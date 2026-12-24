import type { GraphData, GraphLink } from "./graph";
import { PLACE_LINKS, landing, pagesOf, type PlaceSection } from "./places.ts";

/**
 * The Brain's 2D view: the sidebar's places as one map, with a line between places that work together. `counts` is how
 * many records each page holds.
 */
export function placeMap(sections: readonly PlaceSection[], counts: ReadonlyMap<string, number>): GraphData {
  const shown = sections.map((section) => section.places.filter((place) => place.id !== "home" && place.id !== "brain")).filter((places) => places.length);
  const places = shown.flat();
  const drawn = new Set(places.map((place) => place.id));
  const links: GraphLink[] = PLACE_LINKS.filter(([a, b]) => drawn.has(a) && drawn.has(b)).map(([source, target]) => ({ source, target }));
  const joined = new Set(links.flatMap((link) => [link.source, link.target]));
  // A place with no line of its own (an add-on's page) hangs off its section's first place, or the map's.
  for (const section of shown)
    for (const place of section) {
      const anchor = place === section[0] ? places[0] : section[0];
      if (!joined.has(place.id) && anchor !== place) links.push({ source: anchor.id, target: place.id });
    }
  return {
    // One group: the renderer draws lines between groups only under the pointer, and this is one map.
    nodes: places.map((place) => {
      const count = pagesOf(place).reduce((sum, view) => sum + (counts.get(view) ?? 0), 0);
      return { id: place.id, label: place.label, group: "Pages", kind: "hub", detail: count ? `${count} in all` : "", href: `#${landing(place)}` };
    }),
    links,
  };
}
