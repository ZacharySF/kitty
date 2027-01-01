/** The look a whole sentence names, as it is typed or as it is heard. Pure. */

/** What is heard in place of a name, without its spaces. */
const HEARD: Record<string, readonly string[]> = {
  c: ["see", "sea", "cee", "si"],
  pretti: ["pretty", "prettie", "prettee"],
  bloodluxe: ["bloodlux", "bloodlooks", "bloodlucks", "bloodlocks", "bloodlust", "bloodluxury"],
  halfblood: ["halfbloods", "halfblooded"],
  red: ["read"],
  speed: ["speeds"],
  "cram-sky": ["cramsskies", "cramskies"],
  sky: ["theskysoutside"],
  desktop: ["mydesktop", "desktop"],
};
const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
const joined = (text: string) => plain(text).replaceAll(" ", "");

/** The id of the look among `looks` that `text` is the name of, with nothing else said but "put on …" or "… theme"; `heard`: by ear. */
export function lookNamed(text: string, looks: readonly { id: string; label: string }[], heard = false): string | null {
  const said = plain(text.replaceAll("-", " ")), bare = said.replace(/^(?:put on|wear|(?:change|switch) to) /, "");
  const ways = [bare, bare.replace(/ (?:theme|look)$/, "")].flatMap((way) => [way, way.replace(/^the /, "")]).map(joined);
  return looks.find(({ id, label }) => ways.some((way) => way === joined(label) || way === joined(label.replace(/^the |'s/i, "")) || (heard && HEARD[id]?.includes(way))))?.id ?? null;
}
